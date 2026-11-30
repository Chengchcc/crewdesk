"use client";

import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  api,
  type EvalDiagnosisResponse,
  type EvalKnobRecipeRow,
  type EvalRunRow,
} from "@/lib/api";
import { t } from "@/lib/i18n";

const VERDICT_META: Record<
  EvalDiagnosisResponse["verdict"],
  { labelKey: string; toneClass: string }
> = {
  adopt: {
    labelKey: "Ready to adopt",
    toneClass: "border-(--ok)/40 bg-(--ok)/12 text-(--ok)",
  },
  healthy: {
    labelKey: "Healthy baseline",
    toneClass: "border-(--ok)/40 bg-(--ok)/12 text-(--ok)",
  },
  tune: {
    labelKey: "Tuning recommended",
    toneClass: "border-(--primary)/40 bg-(--primary)/12 text-(--primary)",
  },
  fix_suite: {
    labelKey: "Review eval cases",
    toneClass: "border-amber-500/40 bg-amber-500/12 text-amber-300",
  },
};

export function EvalDiagnosisCard({
  run,
  isRunningExperiment,
  onQuickRunRecipe,
  onTuneRecipe,
}: {
  run: EvalRunRow;
  isRunningExperiment: boolean;
  onQuickRunRecipe: (recipe: EvalKnobRecipeRow) => void;
  onTuneRecipe: (recipe: EvalKnobRecipeRow) => void;
}) {
  const [diagnosisState, setDiagnosisState] = useState<{
    evalRunId: string;
    data: EvalDiagnosisResponse;
  } | null>(null);
  const diagnosis = diagnosisState?.evalRunId === run.evalRunId ? diagnosisState.data : null;

  const diagnoseMutation = useMutation({
    mutationFn: (useAi: boolean) => api.diagnoseEvalRun(run.evalRunId, { useAi }),
    onSuccess: (data) => setDiagnosisState({ evalRunId: run.evalRunId, data }),
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : t("Failed to run diagnosis")),
  });

  const verdictMeta = diagnosis ? VERDICT_META[diagnosis.verdict] : null;

  return (
    <div className="rounded-xl border border-(--primary)/25 bg-(--canvas-soft)/45 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="size-4 text-(--primary)" />
          <span className="text-xs font-medium text-(--ink-strong)">
            {t("AI Diagnosis & Knob Recommendations")}
          </span>
          {diagnosis && verdictMeta && (
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${verdictMeta.toneClass}`}
            >
              {t(verdictMeta.labelKey)}
            </span>
          )}
          {diagnosis && (
            <span className="rounded-full border border-(--hairline) bg-(--panel) px-2 py-0.5 font-mono text-[10px] text-(--mute)">
              {diagnosis.source === "ai"
                ? `AI · ${diagnosis.advisorModel?.split("/").pop() ?? "advisor"}`
                : t("Heuristic")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={diagnosis ? "outline" : "default"}
            disabled={diagnoseMutation.isPending || run.status === "running"}
            onClick={() => diagnoseMutation.mutate(true)}
          >
            {diagnoseMutation.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {diagnosis ? t("Re-diagnose with AI") : t("AI diagnose & recommend")}
          </Button>
        </div>
      </div>

      {!diagnosis && !diagnoseMutation.isPending && (
        <p className="mt-2 text-xs text-(--mute)">
          {t(
            "Let AI inspect failed graders, latency, actual model_ref, and live SOUL.md to propose 1-click isolated tuning recipes.",
          )}
        </p>
      )}

      {diagnoseMutation.isPending && (
        <p className="mt-2 text-xs text-(--mute)">
          {t("Analyzing failed cases and synthesizing tuning recipes…")}
        </p>
      )}

      {diagnosis && (
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-relaxed text-(--ink)">{diagnosis.summary}</p>

          {diagnosis.findings.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {diagnosis.findings.map((f, idx) => (
                <div
                  key={idx}
                  title={f.detail}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${
                    f.severity === "high"
                      ? "border-(--err)/35 bg-(--err)/10 text-(--err)"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  <AlertTriangle className="size-3 shrink-0" />
                  <span className="font-medium">{f.pattern}</span>
                  {f.caseIds.length > 0 && (
                    <span className="font-mono text-[10px] opacity-80">
                      ({f.caseIds.slice(0, 4).join(", ")})
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {diagnosis.recipes.length > 0 ? (
            <div className="grid gap-2.5 lg:grid-cols-2">
              {diagnosis.recipes.map((recipe) => (
                <div
                  key={recipe.id}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-(--hairline) bg-(--panel) p-3.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-xs font-medium text-(--ink-strong)">
                        {recipe.title}
                      </span>
                      <span className="rounded border border-(--hairline) px-1.5 py-0.5 font-mono text-[9px] text-(--mute)">
                        {recipe.scope === "failed" ? t("Failed cases") : t("All cases")}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-(--mute)">{recipe.rationale}</p>
                    <p className="text-[11px] text-(--ok)">{recipe.expectedImpact}</p>
                    <div className="flex flex-wrap gap-1 pt-0.5 font-mono text-[10px]">
                      {recipe.modelOverride && (
                        <span className="rounded-full border border-(--primary)/30 bg-(--primary)/10 px-2 py-0.5 text-(--primary)">
                          {t("Model")}: {recipe.modelOverride}
                        </span>
                      )}
                      {recipe.reasoningEffort && (
                        <span className="rounded-full border border-(--hairline) px-2 py-0.5 text-(--ink)">
                          {t("Reasoning")}: {recipe.reasoningEffort}
                        </span>
                      )}
                      {recipe.promptOverride && (
                        <span className="rounded-full border border-(--primary)/30 bg-(--primary)/10 px-2 py-0.5 text-(--primary)">
                          Prompt / SOUL
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-(--hairline)/60 pt-2.5">
                    <Button
                      type="button"
                      size="sm"
                      disabled={isRunningExperiment}
                      onClick={() => onQuickRunRecipe(recipe)}
                    >
                      <Play className="size-3.5" />
                      {t("Run recipe")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onTuneRecipe(recipe)}
                    >
                      <SlidersHorizontal className="size-3.5" />
                      {t("Edit in workbench")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-(--ok)">
              <CheckCircle2 className="size-3.5" />
              <span>{t("No further knob changes needed for this run.")}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
