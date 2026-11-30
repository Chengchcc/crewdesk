"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, type RunDiagnosisResponse } from "@/lib/api";
import { t } from "@/lib/i18n";

export function RunDiagnosisCard({
  runId,
  agentId,
  conversationId,
  status,
}: {
  runId: string;
  agentId: string;
  conversationId: string;
  status: string;
}) {
  const isAbnormal = status === "failed" || status === "timeout" || status === "aborted";
  const [aiState, setAiState] = useState<{ runId: string; data: RunDiagnosisResponse } | null>(
    null,
  );
  const aiDiagnosis = aiState?.runId === runId ? aiState.data : null;

  const heuristicQuery = useQuery({
    queryKey: ["run-diagnosis-heuristic", runId],
    queryFn: () => api.diagnoseRun(runId, { useAi: false }),
    enabled: isAbnormal,
  });

  const aiMutation = useMutation({
    mutationFn: () => api.diagnoseRun(runId, { useAi: true }),
    onSuccess: (data) => setAiState({ runId, data }),
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : t("Failed to run diagnosis")),
  });

  const diagnosis = aiDiagnosis ?? heuristicQuery.data ?? null;

  function renderNextAction(action: RunDiagnosisResponse["suggestedAction"]) {
    if (action.kind === "tune_member") {
      return (
        <Link
          href={`/team/${encodeURIComponent(agentId)}/edit`}
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          {action.label}
          <ArrowUpRight className="size-3.5" />
        </Link>
      );
    }
    if (action.kind === "open_chat") {
      return (
        <Link
          href={`/chat/${encodeURIComponent(conversationId)}`}
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          {action.label}
          <ArrowUpRight className="size-3.5" />
        </Link>
      );
    }
    if (action.kind === "check_provider") {
      return (
        <Link
          href="/system/settings"
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          {action.label}
          <ArrowUpRight className="size-3.5" />
        </Link>
      );
    }
    if (action.kind === "promote_eval") {
      return (
        <Link
          href="#run-feedback-bar"
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          {action.label}
        </Link>
      );
    }
    return null;
  }

  return (
    <section
      className={`rounded-2xl border p-5 ${
        isAbnormal ? "border-(--err)/30 bg-(--err)/5" : "border-white/6 bg-(--panel)"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {isAbnormal ? (
            <AlertTriangle className="size-4 text-(--err)" />
          ) : (
            <Sparkles className="size-4 text-(--primary)" />
          )}
          <h2 className="text-[10px] tracking-[1.8px] uppercase text-(--faint)">
            {t("Root-cause diagnosis")}
          </h2>
          {diagnosis && (
            <span className="rounded-full border border-(--hairline) bg-(--panel) px-2 py-0.5 font-mono text-[10px] text-(--mute)">
              {diagnosis.source === "ai"
                ? `AI · ${diagnosis.advisorModel?.split("/").pop() ?? "advisor"}`
                : t("Heuristic")}
            </span>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant={diagnosis?.source === "ai" ? "outline" : "default"}
          disabled={aiMutation.isPending}
          onClick={() => aiMutation.mutate()}
        >
          {aiMutation.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          {diagnosis ? t("AI deep diagnosis") : t("Diagnose with AI")}
        </Button>
      </div>

      {!diagnosis && !heuristicQuery.isPending && !aiMutation.isPending && (
        <p className="mt-2 text-xs text-(--mute)">
          {t(
            "Summarize tool errors, latency bottlenecks, and recommended next actions in one click.",
          )}
        </p>
      )}

      {(heuristicQuery.isPending || aiMutation.isPending) && !diagnosis && (
        <p className="mt-2 text-xs text-(--mute)">{t("Analyzing run trace…")}</p>
      )}

      {diagnosis && (
        <div className="mt-3 space-y-2.5">
          <div className="flex items-start gap-2">
            {diagnosis.category === "healthy" ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" />
            ) : (
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
            )}
            <div>
              <p className="text-sm font-medium text-(--ink-strong)">{diagnosis.headline}</p>
              <p className="mt-1 text-xs leading-relaxed text-(--mute)">{diagnosis.rootCause}</p>
            </div>
          </div>

          {diagnosis.evidence.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {diagnosis.evidence.map((item, idx) => (
                <span
                  key={idx}
                  className="rounded-md border border-(--hairline) bg-(--panel) px-2 py-0.5 font-mono text-[10px] text-(--ink)"
                >
                  {item}
                </span>
              ))}
            </div>
          )}

          {diagnosis.suggestedAction.kind !== "none" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-(--hairline) bg-(--panel) px-3.5 py-2.5">
              <span className="text-xs text-(--ink)">{diagnosis.suggestedAction.detail}</span>
              {renderNextAction(diagnosis.suggestedAction)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
