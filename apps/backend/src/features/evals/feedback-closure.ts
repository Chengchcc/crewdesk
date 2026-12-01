import type { Database } from "bun:sqlite";
import { extractText } from "@chengchenccc/message";
import type { AiJsonAdvisor } from "../../infra/ai-advisor.js";
import { finalAnswerMessage } from "../agent-run/execution-input.js";
import type { BackendRunOutcome } from "../agent-run/protocol/index.js";
import type { RequirementView } from "../requirement/domain.js";
import type { RequirementService } from "../requirement/service.js";

/** Result of assessing whether human feedback on a Run should close or reopen
 *  the associated Requirement (事项). */
export type FeedbackRequirementAction =
  | { readonly action: "none" }
  | {
      readonly action: "keep_open";
      readonly requirementId: string;
      readonly title: string;
      readonly reason: string;
    }
  | {
      readonly action: "closed";
      readonly requirementId: string;
      readonly title: string;
      readonly reason: string;
    }
  | {
      readonly action: "reopened";
      readonly requirementId: string;
      readonly title: string;
      readonly reason: string;
    };

export interface FeedbackClosureDeps {
  readonly db: Database;
  readonly requirementSvc: RequirementService;
  readonly aiAdvisor?: AiJsonAdvisor | null;
}

export interface FeedbackClosureInput {
  readonly runId: string;
  readonly rating: "up" | "down";
  readonly tags?: readonly string[];
  readonly note?: string | null;
}

export interface RecentConversationFeedback {
  readonly feedbackId: string;
  readonly runId: string;
  readonly rating: "up" | "down";
  readonly tags: readonly string[];
  readonly note: string | null;
  readonly updatedAt: number;
}

interface RunLookupRow {
  readonly runId: string;
  readonly conversationId: string;
  readonly requirementId: string | null;
  readonly status: string;
  readonly terminalResult: string | null;
  readonly createdAt: number;
  readonly terminalAt: number | null;
}

interface ArtifactSummaryRow {
  readonly folder: string;
  readonly filename: string;
  readonly mimeType: string;
}

const FEEDBACK_UP_EVIDENCE = "feedback:up";

function parseTags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.trim() !== "")
      : [];
  } catch {
    return [];
  }
}

function extractAssistantReply(terminalResultJson: string | null): string {
  if (!terminalResultJson) return "";
  try {
    const outcome = JSON.parse(terminalResultJson) as BackendRunOutcome | null;
    const msg = finalAnswerMessage(outcome?.messages ?? []);
    if (!msg) return "";
    return extractText(msg).trim();
  } catch {
    return "";
  }
}

function listCandidateRequirements(
  db: Database,
  conversationId: string,
  status: "open" | "done",
  limit = 5,
): Array<{ requirementId: string; createdAt: number }> {
  return db
    .query(
      `SELECT DISTINCT r.requirement_id AS requirementId, r.created_at AS createdAt, r.updated_at AS updatedAt
         FROM requirement r
         LEFT JOIN conversation_requirement cr ON cr.requirement_id = r.requirement_id
        WHERE r.status = ?
          AND (r.origin_conversation_id = ? OR cr.conversation_id = ?)
        ORDER BY r.updated_at DESC, r.created_at DESC
        LIMIT ?`,
    )
    .all(status, conversationId, conversationId, limit) as Array<{
    requirementId: string;
    createdAt: number;
  }>;
}

/** Query the most recent human feedback rows on runs belonging to a conversation.
 *  Used both for closure assessment and for live PA next-turn prompt injection. */
export function listRecentFeedbackForConversation(
  db: Database,
  conversationId: string,
  limit = 5,
): RecentConversationFeedback[] {
  const rows = db
    .query(
      `SELECT f.feedback_id AS feedbackId,
              f.run_id AS runId,
              f.rating AS rating,
              f.tags_json AS tagsJson,
              f.note AS note,
              f.updated_at AS updatedAt
         FROM run_feedback f
         INNER JOIN agent_run r ON r.run_id = f.run_id
        WHERE r.conversation_id = ?
        ORDER BY f.updated_at DESC
        LIMIT ?`,
    )
    .all(conversationId, limit) as Array<{
    feedbackId: string;
    runId: string;
    rating: string;
    tagsJson: string | null;
    note: string | null;
    updatedAt: number;
  }>;
  return rows.map((row) => ({
    feedbackId: row.feedbackId,
    runId: row.runId,
    rating: row.rating === "down" ? "down" : "up",
    tags: parseTags(row.tagsJson),
    note: row.note ?? null,
    updatedAt: row.updatedAt,
  }));
}

/** Format recent human feedback for injection into the PA's next-turn system prompt.
 *  Returns empty string when the conversation has no feedback rows (zero prompt bloat). */
export function renderRecentFeedbackBlock(rows: readonly RecentConversationFeedback[]): string {
  if (rows.length === 0) return "";
  const lines = rows.map((row) => {
    const parts = [`- [${row.rating}] run=${row.runId}`];
    if (row.tags.length > 0) parts.push(`tags=[${row.tags.join(", ")}]`);
    if (row.note && row.note.trim() !== "") parts.push(`note=${JSON.stringify(row.note.trim())}`);
    return parts.join(" ");
  });
  return [
    "",
    "",
    "## Recent Human Feedback in This Conversation",
    "The user recently left quick 👍/👎 reactions on completed turns in this conversation. Pay close attention to any 👎 feedback and tags (`incomplete` = task not finished yet, `misaligned` = wrong direction, `low_quality` = quality below expectations) — adjust your approach or continue unfinished work without making the user re-explain.",
    ...lines,
  ].join("\n");
}

function listArtifactsForContext(
  db: Database,
  requirementId: string,
  conversationId: string,
  runId: string,
): ArtifactSummaryRow[] {
  try {
    return db
      .query(
        `SELECT folder, filename, mime_type AS mimeType
           FROM artifact
          WHERE requirement_id = ? OR run_id = ? OR conversation_id = ?
          ORDER BY updated_at DESC
          LIMIT 8`,
      )
      .all(requirementId, runId, conversationId) as ArtifactSummaryRow[];
  } catch {
    return [];
  }
}

function hasAutoCloseEvidenceForRun(view: RequirementView, runId: string): boolean {
  const ev = view.requirement.acceptedEvidence ?? [];
  return ev.includes(FEEDBACK_UP_EVIDENCE) && ev.includes(`run:${runId}`);
}

const CLOSURE_SYSTEM_PROMPT = `You judge whether a user's thumbs-up (👍) reaction on a completed assistant turn means the tracked Requirement (事项) is now fully complete and ready to archive.

Decision rule (strictly conservative):
- Return "close" ONLY when the assistant's reply and the linked runs/artifacts clearly show the requirement's stated goal and expected deliverables have been fulfilled, and the assistant is not waiting for further stages or follow-up actions.
- Return "keep_open" whenever there is reasonable doubt: e.g., this was only an intermediate step (an outline, chapter 1 of many, a status update, a plan/proposal awaiting execution), the reply explicitly proposes next steps or asks a question to continue, or key deliverables/acceptance criteria remain unaddressed.

Respond with strict JSON only:
{"action": "close" | "keep_open", "reason": "one concise sentence"}`;

function buildClosurePrompt(input: {
  view: RequirementView;
  runId: string;
  assistantReply: string;
  artifacts: readonly ArtifactSummaryRow[];
  recentFeedback: readonly RecentConversationFeedback[];
  tags?: readonly string[];
  note?: string | null;
}): string {
  const { requirement: req, runs, workflowExecutions = [] } = input.view;
  const sections: string[] = [];

  sections.push(
    [
      "## Tracked Requirement",
      `Title: ${req.title}`,
      `Goal: ${req.goal}`,
      req.expectedDeliverables ? `Expected deliverables: ${req.expectedDeliverables}` : null,
      req.acceptanceCriteria ? `Acceptance criteria: ${req.acceptanceCriteria}` : null,
      req.constraints ? `Constraints: ${req.constraints}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  const runLines = runs
    .slice(0, 8)
    .map(
      (r) =>
        `- ${r.runId}: status=${r.status}${r.verification ? ` verification=${r.verification}` : ""}`,
    );
  const wfLines = workflowExecutions
    .slice(0, 5)
    .map((w) => `- workflow ${w.workflowId} (${w.executionId}): status=${w.status}`);
  if (runLines.length > 0 || wfLines.length > 0) {
    sections.push(["## Linked Runs & Workflows", ...runLines, ...wfLines].join("\n"));
  }

  if (input.artifacts.length > 0) {
    sections.push(
      [
        "## Artifacts Produced",
        ...input.artifacts.map((a) => `- ${a.folder}/${a.filename} (${a.mimeType})`),
      ].join("\n"),
    );
  }

  const replySnippet =
    input.assistantReply.length > 1800
      ? `${input.assistantReply.slice(0, 1800)}\n...(truncated)`
      : input.assistantReply || "(empty reply)";
  sections.push(`## Assistant Reply User Liked (👍 on ${input.runId})\n${replySnippet}`);

  const feedbackMeta: string[] = [];
  if (input.tags && input.tags.length > 0) feedbackMeta.push(`tags=[${input.tags.join(", ")}]`);
  if (input.note && input.note.trim() !== "") feedbackMeta.push(`note=${input.note.trim()}`);
  if (feedbackMeta.length > 0) {
    sections.push(`## User Feedback Details\n${feedbackMeta.join("; ")}`);
  }

  if (input.recentFeedback.length > 0) {
    sections.push(
      [
        "## Recent Feedback in Conversation",
        ...input.recentFeedback
          .slice(0, 5)
          .map(
            (f) =>
              `- [${f.rating}] ${f.runId}${f.tags.length > 0 ? ` tags=[${f.tags.join(",")}]` : ""}${f.note ? ` note="${f.note}"` : ""}`,
          ),
      ].join("\n"),
    );
  }

  return sections.join("\n\n");
}

/** Evaluate whether human feedback (`up` or `down`) on a Run should auto-close
 *  an open Requirement or reopen one that was previously auto-closed by this run. */
export async function assessRequirementClosure(
  deps: FeedbackClosureDeps,
  input: FeedbackClosureInput,
): Promise<FeedbackRequirementAction> {
  const { db, requirementSvc, aiAdvisor } = deps;
  const run = db
    .query(
      `SELECT run_id AS runId,
              conversation_id AS conversationId,
              requirement_id AS requirementId,
              status,
              terminal_result AS terminalResult,
              created_at AS createdAt,
              terminal_at AS terminalAt
         FROM agent_run
        WHERE run_id = ?`,
    )
    .get(input.runId) as RunLookupRow | null;
  if (!run) return { action: "none" };

  // ─── Thumbs-down: never close; reopen if this exact run previously auto-closed a requirement ───
  if (input.rating === "down") {
    const candidateIds: string[] = [];
    if (run.requirementId) candidateIds.push(run.requirementId);
    for (const c of listCandidateRequirements(db, run.conversationId, "done", 5)) {
      if (!candidateIds.includes(c.requirementId)) candidateIds.push(c.requirementId);
    }
    for (const reqId of candidateIds) {
      let view: RequirementView;
      try {
        view = requirementSvc.get(reqId);
      } catch {
        continue;
      }
      if (view.requirement.status === "done" && hasAutoCloseEvidenceForRun(view, input.runId)) {
        requirementSvc.update(reqId, {
          status: "open",
          acceptedAt: null,
          acceptedEvidence: null,
        });
        return {
          action: "reopened",
          requirementId: reqId,
          title: view.requirement.title,
          reason: "reopened by thumbs-down feedback",
        };
      }
    }
    return { action: "none" };
  }

  // ─── Thumbs-up: locate active open Requirement ───
  let targetView: RequirementView | null = null;
  if (run.requirementId) {
    try {
      const view = requirementSvc.get(run.requirementId);
      if (view.requirement.status === "open") targetView = view;
    } catch {
      targetView = null;
    }
  } else {
    const runEnd = (run.terminalAt ?? run.createdAt) + 60_000;
    const candidates = listCandidateRequirements(db, run.conversationId, "open", 5);
    const match = candidates.find((c) => c.createdAt <= runEnd);
    if (match) {
      try {
        const view = requirementSvc.get(match.requirementId);
        if (view.requirement.status === "open") targetView = view;
      } catch {
        targetView = null;
      }
    }
  }
  if (!targetView) return { action: "none" };

  const { requirement: req, runs, requests, workflowExecutions = [] } = targetView;

  // ─── Hard deterministic guardrail (0 tokens): never close with active work or pending asks ───
  const hasBlockingRequest =
    requests.some((r) => r.status === "pending" && (r.owner ?? "user") === "user") ||
    workflowExecutions.some((w) => w.status === "waiting_human");
  if (hasBlockingRequest) {
    return {
      action: "keep_open",
      requirementId: req.requirementId,
      title: req.title,
      reason: "pending user request or human workflow gate",
    };
  }

  const hasLiveWork =
    runs.some((r) => r.status === "running" || r.status === "waiting") ||
    workflowExecutions.some((w) => w.status === "running");
  if (hasLiveWork) {
    return {
      action: "keep_open",
      requirementId: req.requirementId,
      title: req.title,
      reason: "linked run or workflow still in progress",
    };
  }

  // ─── AI judgment (conservative; fail-safe keep_open if advisor unavailable) ───
  if (!aiAdvisor) {
    return {
      action: "keep_open",
      requirementId: req.requirementId,
      title: req.title,
      reason: "ai advisor unavailable",
    };
  }

  const assistantReply = extractAssistantReply(run.terminalResult);
  const artifacts = listArtifactsForContext(db, req.requirementId, run.conversationId, run.runId);
  const recentFeedback = listRecentFeedbackForConversation(db, run.conversationId, 5);
  const userPrompt = buildClosurePrompt({
    view: targetView,
    runId: run.runId,
    assistantReply,
    artifacts,
    recentFeedback,
    tags: input.tags,
    note: input.note,
  });

  const advised = await aiAdvisor
    .askJson<{ action?: unknown; reason?: unknown }>({
      systemPrompt: CLOSURE_SYSTEM_PROMPT,
      userPrompt,
      timeoutMs: 12_000,
    })
    .catch(() => null);
  const decision = advised?.data ?? null;

  const reason =
    typeof decision?.reason === "string" && decision.reason.trim() !== ""
      ? decision.reason.trim()
      : "conservative default";

  if (decision?.action !== "close") {
    return {
      action: "keep_open",
      requirementId: req.requirementId,
      title: req.title,
      reason,
    };
  }

  const passedRefs = runs
    .filter((r) => r.runId !== run.runId && r.verification === "passed")
    .map((r) => `run:${r.runId} passed`);
  const acceptedEvidence = [FEEDBACK_UP_EVIDENCE, `run:${run.runId}`, ...passedRefs];

  requirementSvc.update(req.requirementId, {
    status: "done",
    acceptedAt: Date.now(),
    acceptedEvidence,
  });

  return {
    action: "closed",
    requirementId: req.requirementId,
    title: req.title,
    reason,
  };
}
