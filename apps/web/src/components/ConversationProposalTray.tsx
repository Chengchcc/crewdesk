"use client";

import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Loader2,
  ShieldAlert,
  Sparkles,
  UserPlus,
  UserRoundCog,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AgentProposalEvalGate } from "@/components/ops/AgentProposalEvalGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAgentList } from "@/features/agents/hooks";
import { useProjectList } from "@/features/projects/hooks";
import { describeProposal, proposalTitle } from "@/features/proposals/describe";
import {
  type ConversationProposal,
  useAdoptProposal,
  useConversationProposals,
  useDiscardProposal,
} from "@/features/proposals/hooks";
import { owningEditorHref, PROPOSAL_KIND_LABELS } from "@/features/proposals/queries";
import { definitionOf, workflowProposalMeta } from "@/features/workflow/proposal-draft";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";

function objectOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function kindIcon(proposal: ConversationProposal) {
  if (proposal.kind === "agent_config") {
    return proposal.targetId === "new" ? UserPlus : UserRoundCog;
  }
  if (proposal.kind === "workflow_definition") return GitBranch;
  return FolderGit2;
}

function kindBadgeLabel(proposal: ConversationProposal): string {
  if (proposal.kind === "agent_config" && proposal.targetId === "new") {
    return t("New member");
  }
  return t(PROPOSAL_KIND_LABELS[proposal.kind]);
}

function InlineWorkflowPreview({ proposal }: { proposal: ConversationProposal }) {
  const def = definitionOf(proposal.payload);
  const meta = workflowProposalMeta(proposal.payload);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<{
    valid: boolean;
    issues: string[];
    scriptNodesBlocked: boolean;
  } | null>(null);
  const [showJson, setShowJson] = useState(false);

  if (def === null) return null;
  const reasons = meta?.requiresApprovalFor ?? [];

  async function runValidate(): Promise<void> {
    if (def === null) return;
    setValidating(true);
    try {
      const res = await api.validateWorkflowDefinition({
        workflowId: proposal.targetId,
        definition: { ...def } as Record<string, unknown>,
      });
      setValidation({
        valid: res.valid,
        issues: res.issues ?? [],
        scriptNodesBlocked: Boolean(res.scriptNodesBlocked),
      });
    } catch (err) {
      setValidation({
        valid: false,
        issues: [err instanceof Error ? err.message : String(err)],
        scriptNodesBlocked: false,
      });
    } finally {
      setValidating(false);
    }
  }

  return (
    <div className="mt-2.5 space-y-2 rounded-lg border border-(--hairline) bg-(--canvas)/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {reasons.includes("script") && (
            <Badge variant="wait" className="gap-1 text-[10px]">
              <Code2 className="size-3" />
              {t("Script approval")}
            </Badge>
          )}
          {reasons.includes("cron") && (
            <Badge variant="wait" className="gap-1 text-[10px]">
              <ShieldAlert className="size-3" />
              {t("Cron approval")}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setShowJson((v) => !v)}
            className="gap-1 text-[11px]"
          >
            {showJson ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            {showJson ? t("Hide definition") : t("Preview definition")}
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={validating}
            onClick={() => void runValidate()}
          >
            <CheckCircle2 className="size-3" />
            {validating ? t("Validating…") : t("Validate")}
          </Button>
        </div>
      </div>

      {validation && (
        <div
          className={`rounded border px-2 py-1.5 font-mono text-[10px] ${
            validation.valid
              ? "border-(--primary)/30 bg-(--primary)/10 text-(--primary)"
              : "border-(--err)/30 bg-(--err)/10 text-(--err)"
          }`}
        >
          <p>{validation.valid ? t("Validation passed") : t("Validation failed")}</p>
          {validation.issues.length > 0 && (
            <p className="mt-1 whitespace-pre-wrap">{validation.issues.join("\n")}</p>
          )}
          {validation.scriptNodesBlocked && (
            <p className="mt-1 text-(--warn)">
              {t("Script nodes are currently disabled by WORKFLOW_SCRIPTS_ENABLED.")}
            </p>
          )}
        </div>
      )}

      {showJson && (
        <pre className="max-h-56 overflow-auto rounded bg-(--panel) p-2.5 font-mono text-[10px] leading-relaxed text-(--body)">
          {JSON.stringify(def, null, 2)}
        </pre>
      )}
    </div>
  );
}

function PendingProposalCard({
  proposal,
  agentNameById,
  projectNameById,
  onAdopt,
  onDiscard,
  busy,
  adopting,
}: {
  proposal: ConversationProposal;
  agentNameById: Map<string, string>;
  projectNameById: Map<string, string>;
  onAdopt: () => void;
  onDiscard: () => void;
  busy: boolean;
  adopting: boolean;
}) {
  const [showSoul, setShowSoul] = useState(false);
  const Icon = kindIcon(proposal);
  const payloadObj = objectOf(proposal.payload);
  const soulText =
    proposal.kind === "agent_config" &&
    typeof payloadObj?.soul === "string" &&
    payloadObj.soul.trim() !== ""
      ? payloadObj.soul.trim()
      : null;

  const lines = describeProposal(proposal.kind, proposal.payload, {
    agentNameOf: (id) => agentNameById.get(id) ?? id,
  });
  const named = proposalTitle(proposal.kind, proposal.payload);
  const fallbackTarget =
    proposal.kind === "agent_config"
      ? (agentNameById.get(proposal.targetId) ?? proposal.targetId)
      : proposal.kind === "project_update"
        ? (projectNameById.get(proposal.targetId) ?? proposal.targetId)
        : proposal.targetId;
  const title = named ?? fallbackTarget;
  const editorHref = owningEditorHref(proposal);

  return (
    <div
      data-proposal-id={proposal.id}
      data-proposal-kind={proposal.kind}
      className="rounded-xl border border-(--primary)/25 bg-(--panel) p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-(--primary)/12 text-(--primary)">
            <Icon className="size-3.5" />
          </span>
          <Badge variant="secondary" className="text-[10px]">
            {kindBadgeLabel(proposal)}
          </Badge>
          <span className="truncate text-sm font-[550] text-(--ink-strong)">{title}</span>
        </div>
        <Badge variant="wait" className="text-[10px]">
          {t("Pending approval")}
        </Badge>
      </div>

      {lines.length > 0 && (
        <ul className="mt-2.5 grid gap-1 sm:grid-cols-2">
          {lines.map((line) => (
            <li
              key={line}
              className="rounded-md bg-(--canvas)/70 px-2.5 py-1 font-mono text-[11px] wrap-break-word text-(--body)"
            >
              {line}
            </li>
          ))}
        </ul>
      )}

      {soulText !== null && (
        <div className="mt-2.5">
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setShowSoul((v) => !v)}
            className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
          >
            {showSoul ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            {showSoul ? t("Hide SOUL.md") : t("Preview SOUL.md")}
          </Button>
          {showSoul && (
            <pre className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-(--hairline) bg-(--canvas) p-3 font-mono text-[11px] leading-relaxed text-(--body)">
              {soulText}
            </pre>
          )}
        </div>
      )}

      {proposal.kind === "workflow_definition" && <InlineWorkflowPreview proposal={proposal} />}

      {proposal.kind === "agent_config" && proposal.targetId !== "new" && (
        <AgentProposalEvalGate
          proposalId={proposal.id}
          agentId={proposal.targetId}
          agentName={fallbackTarget}
          payload={proposal.payload}
        />
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-(--hairline)/80 pt-3">
        <Button size="sm" disabled={busy} onClick={onAdopt} className="gap-1.5">
          {adopting ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Check className="size-3.5" />
          )}
          {adopting ? t("Applying…") : t("Approve & Apply")}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDiscard} className="gap-1">
          <X className="size-3.5" />
          {t("Discard")}
        </Button>
        {editorHref !== null && (
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={editorHref} />}
            className="ml-auto gap-1 text-xs"
          >
            {t("Customize in editor")}
            <ExternalLink className="size-3" />
          </Button>
        )}
      </div>
    </div>
  );
}

/** Inline proposal preview & 1-click approval tray rendered inside the
 *  originating conversation so users never have to hop across pages to review
 *  and apply agent, project, or workflow proposals. */
export function ConversationProposalTray({
  conversationId,
  busy,
}: {
  conversationId: string;
  busy: boolean;
}) {
  const { data } = useConversationProposals(conversationId, {
    refetchInterval: busy ? 3000 : false,
  });
  const agents = useAgentList();
  const projects = useProjectList();
  const adopt = useAdoptProposal();
  const discard = useDiscardProposal();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeOp, setActiveOp] = useState<"adopt" | "discard" | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  const proposals = data?.proposals ?? [];
  if (proposals.length === 0) return null;

  const pending = proposals.filter((p) => p.status === "pending");
  const resolved = proposals.filter((p) => p.status !== "pending");

  const agentNameById = new Map((agents.data ?? []).map((a) => [a.id, a.name] as const));
  const projectNameById = new Map(
    (projects.data?.projects ?? []).map((p) => [p.projectId, p.name] as const),
  );

  return (
    <section aria-label={t("Conversation proposals")} className="mt-4 space-y-2.5">
      {pending.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-(--mute)">
            <Sparkles className="size-3.5 text-(--primary)" />
            <span>
              {pending.length === 1
                ? t("1 proposal awaiting your approval")
                : t("{n} proposals awaiting your approval", { n: pending.length })}
            </span>
          </div>
          {pending.map((proposal) => {
            const isBusy = activeId === proposal.id && (adopt.isPending || discard.isPending);
            return (
              <PendingProposalCard
                key={proposal.id}
                proposal={proposal}
                agentNameById={agentNameById}
                projectNameById={projectNameById}
                busy={isBusy}
                adopting={isBusy && activeOp === "adopt"}
                onAdopt={() => {
                  setActiveId(proposal.id);
                  setActiveOp("adopt");
                  adopt.mutate(proposal.id, {
                    onSettled: () => {
                      setActiveId(null);
                      setActiveOp(null);
                    },
                  });
                }}
                onDiscard={() => {
                  setActiveId(proposal.id);
                  setActiveOp("discard");
                  discard.mutate(proposal.id, {
                    onSettled: () => {
                      setActiveId(null);
                      setActiveOp(null);
                    },
                  });
                }}
              />
            );
          })}
        </div>
      )}

      {resolved.length > 0 && (
        <div className="rounded-lg border border-(--hairline) bg-(--panel)/60 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-(--mute)">
              {resolved.length === 1
                ? t("1 resolved proposal in this session")
                : t("{n} resolved proposals in this session", { n: resolved.length })}
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setShowResolved((v) => !v)}
              className="h-6 gap-1 px-1.5 text-[11px] text-(--mute)"
            >
              {showResolved ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
              {showResolved ? t("Hide") : t("Show")}
            </Button>
          </div>
          {showResolved && (
            <ul className="mt-2 space-y-1.5 border-t border-(--hairline)/70 pt-2">
              {resolved.map((p) => {
                const title = proposalTitle(p.kind, p.payload) ?? p.targetId;
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Badge
                        variant={p.status === "adopted" ? "default" : "secondary"}
                        className="text-[10px]"
                      >
                        {p.status === "adopted" ? t("Adopted") : t("Discarded")}
                      </Badge>
                      <span className="truncate font-medium text-(--ink)">{title}</span>
                      {p.resolutionSummary && (
                        <span className="truncate font-mono text-[10px] text-(--mute)">
                          · {p.resolutionSummary}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
