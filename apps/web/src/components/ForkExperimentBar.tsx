"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, FlaskConical, GitFork, Loader2, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ChatFeedbackDialog } from "@/components/ChatFeedbackDialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { forkComparisonQuery } from "@/features/ops/queries";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";

interface ForkExperimentBarProps {
  conversationId: string;
  forkSourceId: string | null;
  busy: boolean;
}

/** Calm A/B experiment bar mounted at the top of a Rewind & Replay forked chat.
 *  Never forces a modal: quietly shows tuned knobs + duration/cost delta vs the
 *  original branch, with 1-click exits to (A) synthesize a bad-vs-good EvalCase
 *  or (B) turn winning knobs into a durable Proposal in `/requirements?tab=proposals`. */
export function ForkExperimentBar({ conversationId, forkSourceId, busy }: ForkExperimentBarProps) {
  const [dismissed, setDismissed] = useState(false);
  const [contrastOpen, setContrastOpen] = useState(false);
  const [proposalId, setProposalId] = useState<string | null>(null);

  const cmpQuery = useQuery({
    ...forkComparisonQuery(conversationId),
    enabled: Boolean(forkSourceId) && !dismissed,
  });

  const { refetch } = cmpQuery;
  // Refetch once the forked run settles so duration/cost deltas and Run IDs refresh.
  useEffect(() => {
    if (!busy && forkSourceId && !dismissed) {
      void refetch();
    }
  }, [busy, forkSourceId, dismissed, refetch]);

  const proposeMutation = useMutation({
    mutationFn: () => api.proposeForkKnobs(conversationId),
    onSuccess: (res) => {
      setProposalId(res.proposalId);
      toast.success(t("Created pending proposal from replay knobs — review it in Proposals"));
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : t("Failed to create proposal")),
  });

  if (!forkSourceId || dismissed) return null;
  const cmp = cmpQuery.data?.comparison ?? null;
  if (!cmp) return null;

  const canPropose = Boolean(
    cmp.knobs.modelOverride || cmp.knobs.reasoningEffort || cmp.knobs.promptPatch,
  );
  const canContrast = Boolean(
    cmp.original?.runId && cmp.forked?.runId && cmp.forked.status === "completed",
  );
  // Stay invisible on plain user-typo forks until a run finishes or knobs were actually changed.
  if (!cmp.hasKnobChanges && !canContrast) return null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--primary)/25 bg-(--primary)/6 px-4 py-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <GitFork className="size-3.5 shrink-0 text-(--primary)" />
          <span className="font-medium text-(--ink-strong)">{t("Rewind A/B branch")}</span>
          {cmp.knobs.modelOverride && (
            <span className="rounded-full border border-(--primary)/35 bg-(--primary)/12 px-2 py-0.5 font-mono text-[10px] text-(--primary)">
              {t("Model: {model}", { model: cmp.knobs.modelOverride })}
            </span>
          )}
          {cmp.knobs.reasoningEffort && (
            <span className="rounded-full border border-(--hairline) bg-(--panel) px-2 py-0.5 font-mono text-[10px] text-(--ink)">
              {t("Effort: {effort}", { effort: cmp.knobs.reasoningEffort })}
            </span>
          )}
          {cmp.knobs.promptPatch && (
            <span
              title={cmp.knobs.promptPatch}
              className="rounded-full border border-(--primary)/35 bg-(--primary)/12 px-2 py-0.5 font-mono text-[10px] text-(--primary)"
            >
              {t("SOUL patch")}
            </span>
          )}
          {cmp.knobs.toolOverrideCount > 0 && (
            <span className="rounded-full border border-(--hairline) bg-(--panel) px-2 py-0.5 font-mono text-[10px] text-(--mute)">
              {t("Tool overrides x{count}", { count: cmp.knobs.toolOverrideCount })}
            </span>
          )}
          {cmp.deltaDurationMs !== null && (
            <span
              className={`font-mono text-[10px] ${
                cmp.deltaDurationMs < 0 ? "text-(--ok)" : "text-(--mute)"
              }`}
            >
              {t("Duration")} {cmp.deltaDurationMs >= 0 ? "+" : ""}
              {(cmp.deltaDurationMs / 1000).toFixed(1)}s
            </span>
          )}
          {cmp.deltaCostUsd !== null && cmp.deltaCostUsd !== 0 && (
            <span
              className={`font-mono text-[10px] ${
                cmp.deltaCostUsd < 0 ? "text-(--ok)" : "text-(--mute)"
              }`}
            >
              {t("Cost")} {cmp.deltaCostUsd >= 0 ? "+" : ""}${cmp.deltaCostUsd.toFixed(4)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canContrast && (
            <Button type="button" size="xs" variant="outline" onClick={() => setContrastOpen(true)}>
              <FlaskConical className="size-3" />
              {t("Save contrastive eval case")}
            </Button>
          )}
          {canPropose && !proposalId && (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={proposeMutation.isPending || busy}
              onClick={() => proposeMutation.mutate()}
            >
              {proposeMutation.isPending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              {t("Propose these knobs")}
            </Button>
          )}
          {proposalId && (
            <Link
              href="/requirements?tab=proposals"
              className={buttonVariants({ size: "xs", variant: "default" })}
            >
              {t("Review proposal")}
              <ArrowUpRight className="size-3" />
            </Link>
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-6 text-(--mute) hover:text-(--ink)"
            title={t("Dismiss experiment bar")}
            aria-label={t("Dismiss experiment bar")}
            onClick={() => setDismissed(true)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {cmp.original?.runId && cmp.forked?.runId && (
        <ChatFeedbackDialog
          runId={cmp.original.runId}
          goodRunId={cmp.forked.runId}
          open={contrastOpen}
          onOpenChange={setContrastOpen}
        />
      )}
    </>
  );
}
