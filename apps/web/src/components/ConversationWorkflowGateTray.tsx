"use client";

import { budgetGateSchema } from "@chengchenccc/api-contract";
import type { AskQuestionInput } from "@chengchenccc/message";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, ExternalLink, GitBranch, Loader2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { AskQuestionCard } from "@/components/workflow/AskQuestionCard";
import { HumanGateContextPanel } from "@/components/workflow/HumanGateContextPanel";
import {
  filteredWorkflowExecutionsQuery,
  workflowExecutionTraceQuery,
  workflowKeys,
} from "@/features/workflow/queries";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";

function WaitingWorkflowGateCard({
  executionId,
  workflowId,
  onSettled,
}: {
  executionId: string;
  workflowId: string;
  onSettled: () => void;
}) {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [instruction, setInstruction] = useState("");
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [busy, setBusy] = useState<"idle" | "handoff" | "budget">("idle");

  const { data: trace } = useQuery({
    ...workflowExecutionTraceQuery(executionId),
    refetchInterval: 5000,
  });

  const pendingHuman = trace?.pendingHuman ?? null;
  const budgetGate = useMemo(() => {
    const parsed = budgetGateSchema.safeParse(
      (pendingHuman?.form as { budgetGate?: unknown } | undefined)?.budgetGate,
    );
    return parsed.success ? parsed.data : undefined;
  }, [pendingHuman]);

  if (trace?.execution.status !== "waiting_human" || !pendingHuman) return null;

  async function handleHandoff() {
    if (!pendingHuman) return;
    setBusy("handoff");
    try {
      await api.handoffWorkflowHumanTask(executionId, {
        nodeId: pendingHuman.nodeId,
        ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
      });
      toast.success(t("Handed off to agent"));
      setInstruction("");
      setHandoffOpen(false);
      onSettled();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Handoff failed"));
    } finally {
      setBusy("idle");
    }
  }

  return (
    <div
      data-workflow-gate-id={executionId}
      className="rounded-xl border border-(--primary)/25 bg-(--panel) p-4 shadow-xs"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-(--primary)/12 text-(--primary)">
            <GitBranch className="size-3.5" />
          </span>
          <Badge variant="secondary" className="text-[10px]">
            {t("Workflow gate")}
          </Badge>
          <span className="truncate font-mono text-xs font-[550] text-(--ink-strong)">
            {workflowId} · {pendingHuman.nodeId}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="wait" className="text-[10px]">
            {t("waiting_human")}
          </Badge>
          <Button
            size="xs"
            variant="ghost"
            nativeButton={false}
            render={<Link href={`/workflows/${workflowId}/executions/${executionId}`} />}
            className="gap-1 text-[11px]"
          >
            {t("Open trace")}
            <ExternalLink className="size-3" />
          </Button>
        </div>
      </div>

      {budgetGate ? (
        <div className="space-y-2.5">
          <div className="text-xs">
            <span className="font-semibold">
              {t("Node “{node}” used up its rework budget", {
                node: budgetGate.nodeId,
              })}
            </span>{" "}
            <span className="text-(--mute)">
              {t("({used} of {max} attempt(s) used; sent back by “{from}”)", {
                used: Math.max(0, budgetGate.attempt - 1),
                max: budgetGate.maxAttempts,
                from: budgetGate.from,
              })}
            </span>
          </div>
          {budgetGate.reason && (
            <div className="rounded bg-(--canvas)/60 p-2 text-[11px] text-(--mute)">
              {t("Last verdict: {reason}", { reason: budgetGate.reason })}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy !== "idle"}
              onClick={async () => {
                setBusy("budget");
                try {
                  await api.resolveWorkflowHumanTask(executionId, {
                    nodeId: pendingHuman.nodeId,
                    answer: { decision: "grant" },
                  });
                  onSettled();
                } finally {
                  setBusy("idle");
                }
              }}
            >
              {t("Grant one more attempt")}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy !== "idle"}
              onClick={async () => {
                const ok = await confirm({
                  title: t("Reject the extra attempt?"),
                  description: t("The execution ends as a failure."),
                  confirmText: t("Reject"),
                  destructive: true,
                });
                if (!ok) return;
                setBusy("budget");
                try {
                  await api.resolveWorkflowHumanTask(executionId, {
                    nodeId: pendingHuman.nodeId,
                    answer: { decision: "reject" },
                  });
                  onSettled();
                } finally {
                  setBusy("idle");
                }
              }}
            >
              {t("Reject and fail the run")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <HumanGateContextPanel
            definition={trace.execution.definition}
            nodeRuns={trace.nodeRuns}
            humanNodeId={pendingHuman.nodeId}
            compact
          />
          <AskQuestionCard
            title={pendingHuman.question ?? t("A few questions")}
            input={{
              questions:
                (pendingHuman.form as { questions?: AskQuestionInput["questions"] } | undefined)
                  ?.questions ?? [],
            }}
            onSubmit={async (result) => {
              await api.resolveWorkflowHumanTask(executionId, {
                nodeId: pendingHuman.nodeId,
                answer: { answers: result.answers } as Record<string, unknown>,
              });
              toast.success(t("Workflow resumed"));
              onSettled();
            }}
          />
        </div>
      )}

      <div className="mt-3 border-t border-(--hairline)/80 pt-3">
        {!handoffOpen ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-(--mute)">
              {t("Need to diverge from the fixed DAG?")}
            </span>
            <Button
              size="xs"
              variant="outline"
              disabled={busy !== "idle"}
              onClick={() => setHandoffOpen(true)}
              className="gap-1.5"
            >
              <ArrowRightLeft className="size-3" />
              {t("Hand off to Agent")}
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Input
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder={t("Optional instruction for the agent…")}
                className="h-8 flex-1 border-(--hairline) bg-(--canvas) text-xs"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && busy === "idle") void handleHandoff();
                }}
              />
              <Button
                size="sm"
                disabled={busy !== "idle"}
                onClick={() => void handleHandoff()}
                className="gap-1.5"
              >
                {busy === "handoff" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ArrowRightLeft className="size-3.5" />
                )}
                {t("Confirm handoff")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== "idle"}
                onClick={() => setHandoffOpen(false)}
              >
                {t("Cancel")}
              </Button>
            </div>
            <p className="text-[11px] text-(--mute)">
              {t(
                "Exits the fixed workflow cleanly and wakes the agent here with the shared workspace and context intact.",
              )}
            </p>
          </div>
        )}
      </div>

      {confirmDialog}
    </div>
  );
}

/** ADR 0086 Decision 4: Inline human-gate cards for any workflow execution
 *  parked at `waiting_human` inside this conversation, so approvals and
 *  convergent->divergent handoffs happen directly in chat. */
export function ConversationWorkflowGateTray({
  conversationId,
  busy,
}: {
  conversationId: string;
  busy: boolean;
}) {
  const qc = useQueryClient();
  const { data } = useQuery({
    ...filteredWorkflowExecutionsQuery({ conversationId }),
    enabled: conversationId !== "",
    refetchInterval: busy ? 3000 : 10_000,
  });

  const waiting = (data?.executions ?? []).filter((e) => e.status === "waiting_human");
  if (waiting.length === 0) return null;

  function handleSettled(executionId: string) {
    void qc.invalidateQueries({
      queryKey: workflowKeys.executionsFiltered({ conversationId }),
    });
    void qc.invalidateQueries({ queryKey: workflowKeys.trace(executionId) });
  }

  return (
    <section aria-label={t("Workflow human gates")} className="mt-4 space-y-2.5">
      {waiting.map((exec) => (
        <WaitingWorkflowGateCard
          key={exec.executionId}
          executionId={exec.executionId}
          workflowId={exec.workflowId}
          onSettled={() => handleSettled(exec.executionId)}
        />
      ))}
    </section>
  );
}
