import type { Database } from "bun:sqlite";
import {
  getActiveRunCardByLarkMessage,
  getInputCardByLarkMessage,
  getProposalCardByLarkMessage,
  getRunCardByLarkMessage,
  getWorkflowCardByLarkMessage,
} from "../bindings-sqlite.js";
import type { RunFeedbackTag } from "./card-state.js";

/**
 * ADR 0031 §6 (revised): card.action.trigger IS reachable — lark-cli ≥1.0.9x
 * exposes it as an EventKey over the same outbound websocket (no public
 * ingress). This module parses one NDJSON callback line into a validated
 * run action and executes it against the Run control API.
 *
 * Trust model (single-operator local deployment, ADR 0026): we never trust
 * action_value alone — the message_id must map to a live card row of THIS
 * chat, and the embedded runId must match that row.
 */

export interface CardActionEvent {
  eventId: string;
  operatorId: string;
  chatId: string;
  messageId: string;
  actionTag: string;
  actionValue: string;
  /** The clicked element's name — form submits may strip `value`, so the
   *  name is the second carrier of identity. */
  actionName?: string;
  /** Card JSON 2.0 form submission: one flat map of field name → value. */
  formValue?: Record<string, string>;
}

export function parseCardActionLine(line: string): CardActionEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const found = searchFields(parsed, 0);
  const complete =
    found.eventId !== undefined &&
    found.operatorId !== undefined &&
    found.chatId !== undefined &&
    found.messageId !== undefined;
  if (!complete) return null;
  return {
    eventId: found.eventId!,
    operatorId: found.operatorId!,
    chatId: found.chatId!,
    messageId: found.messageId!,
    actionTag: found.actionTag ?? "",
    actionValue: found.actionValue ?? "",
    actionName: found.actionName,
    formValue: found.formValue,
  };
}

interface FoundFields {
  eventId?: string;
  operatorId?: string;
  chatId?: string;
  messageId?: string;
  actionTag?: string;
  actionValue?: string;
  actionName?: string;
  formValue?: Record<string, string>;
}

function searchFields(node: unknown, depth: number): FoundFields {
  const found: FoundFields = {};
  collectFields(node, depth, found);
  return found;
}

function collectFields(node: unknown, depth: number, found: FoundFields): void {
  if (depth > 4 || typeof node !== "object" || node === null) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "form_value" && typeof value === "object" && value !== null) {
      // Card JSON 2.0 carries every form field in one map. Values arrive as
      // strings, booleans (checkers) or arrays (multi-select); flatten so a
      // reader never has to guess. Never recurse into user-controlled form
      // fields (they must never overwrite envelope identity fields).
      if (found.formValue === undefined) {
        const flat: Record<string, string> = {};
        for (const [k, v] of Object.entries(value)) {
          if (typeof v === "string") flat[k] = v;
          else if (typeof v === "number" || typeof v === "boolean") flat[k] = String(v);
          else if (Array.isArray(v)) {
            flat[k] = v.filter((x): x is string => typeof x === "string").join(",");
          }
        }
        found.formValue = flat;
      }
      continue;
    }
    if (typeof value !== "string") continue;
    // Outer envelope fields take precedence — deeper nested payloads must never
    // overwrite already-extracted envelope identity fields.
    if (key === "event_id" && found.eventId === undefined) found.eventId = value;
    if (key === "operator_id" && found.operatorId === undefined) found.operatorId = value;
    if (key === "chat_id" && found.chatId === undefined) found.chatId = value;
    if (key === "message_id" && found.messageId === undefined) found.messageId = value;
    if (key === "action_tag" && found.actionTag === undefined) found.actionTag = value;
    if (key === "action_value" && found.actionValue === undefined) found.actionValue = value;
    if (key === "action_name" && found.actionName === undefined) found.actionName = value;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "form_value") continue;
    if (typeof value === "object" && value !== null) collectFields(value, depth + 1, found);
  }
}

export type RunCardAction =
  | { action: "stop"; runId: string }
  | { action: "feedback_up"; runId: string }
  | { action: "feedback_down"; runId: string }
  | { action: "feedback_tag"; runId: string; tag: RunFeedbackTag }
  | { action: "undo_req_close"; runId: string; requirementId: string }
  | {
      action: "workflow_human";
      executionId: string;
      nodeId: string;
      approved: boolean;
      answer?: Record<string, unknown>;
      label?: string;
    }
  | {
      action: "workflow_handoff";
      executionId: string;
      nodeId: string;
    }
  | {
      action: "workflow_replay";
      executionId: string;
      fromNodeId: string;
    }
  | { action: "proposal_decision"; proposalId: string; decision: "adopted" | "discarded" }
  /** ADR 0037: drop a message that is still waiting. Cancels THAT input — the
   *  turn already running is untouched. */
  | { action: "cancel_input"; inputId: string }
  /** #64: fold this waiting message into the running turn as a steering
   *  addition — Claude Tag's "reply in the thread to steer", as a button. */
  | { action: "steer_input"; inputId: string }
  /** The `*_always` answers use the agent's own always-options: every later call
   *  of the same tool in this run is allowed (`approve_always`) or refused
   *  (`reject_always`) without asking again. */
  | {
      action: "approve" | "approve_always" | "reject" | "reject_always";
      runId: string;
      callId: string;
    }
  | {
      action: "answer_ask";
      runId: string;
      callId: string;
      questionId: string;
      selectedValue: string;
      /** A Card JSON 2.0 form submit carries free text instead of a choice. */
      freeText?: string;
    };

export function decodeActionValue(raw: string): RunCardAction | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const runId = "runId" in parsed ? parsed.runId : undefined;
  const action = "action" in parsed ? parsed.action : undefined;
  const callId = "callId" in parsed ? parsed.callId : undefined;
  const questionId = "questionId" in parsed ? parsed.questionId : undefined;
  const selectedValue = "selectedValue" in parsed ? parsed.selectedValue : undefined;
  const inputId = "inputId" in parsed ? parsed.inputId : undefined;
  const executionId = "executionId" in parsed ? parsed.executionId : undefined;
  const wfNodeId = "nodeId" in parsed ? parsed.nodeId : undefined;
  const proposalId = "proposalId" in parsed ? parsed.proposalId : undefined;
  const proposalDecision = "decision" in parsed ? parsed.decision : undefined;
  if (
    action === "proposal_decision" &&
    typeof proposalId === "string" &&
    proposalId.length > 0 &&
    (proposalDecision === "adopted" || proposalDecision === "discarded")
  ) {
    return { action: "proposal_decision", proposalId, decision: proposalDecision };
  }
  if (action === "cancel_input" && typeof inputId === "string" && inputId.length > 0) {
    return { action: "cancel_input", inputId };
  }
  if (action === "steer_input" && typeof inputId === "string" && inputId.length > 0) {
    return { action: "steer_input", inputId };
  }
  const runIdValid = typeof runId === "string" && runId.length > 0;
  const callIdValid = typeof callId === "string" && callId.length > 0;
  const approved = "approved" in parsed ? parsed.approved : undefined;
  const wfAnswer = "answer" in parsed ? parsed.answer : undefined;
  const wfLabel = "label" in parsed ? parsed.label : undefined;
  if (
    action === "workflow_human" &&
    typeof executionId === "string" &&
    executionId.length > 0 &&
    typeof wfNodeId === "string" &&
    wfNodeId.length > 0
  ) {
    if (typeof approved === "boolean") {
      return { action: "workflow_human", executionId, nodeId: wfNodeId, approved };
    }
    if (typeof wfAnswer === "object" && wfAnswer !== null && !Array.isArray(wfAnswer)) {
      return {
        action: "workflow_human",
        executionId,
        nodeId: wfNodeId,
        approved: true,
        answer: Object.fromEntries(Object.entries(wfAnswer)),
        ...(typeof wfLabel === "string" && wfLabel.trim() !== "" ? { label: wfLabel.trim() } : {}),
      };
    }
  }
  if (
    action === "workflow_handoff" &&
    typeof executionId === "string" &&
    executionId.length > 0 &&
    typeof wfNodeId === "string" &&
    wfNodeId.length > 0
  ) {
    return { action: "workflow_handoff", executionId, nodeId: wfNodeId };
  }
  const fromNodeId = "fromNodeId" in parsed ? parsed.fromNodeId : undefined;
  if (
    action === "workflow_replay" &&
    typeof executionId === "string" &&
    executionId.length > 0 &&
    typeof fromNodeId === "string" &&
    fromNodeId.length > 0
  ) {
    return { action: "workflow_replay", executionId, fromNodeId };
  }
  if (action === "stop" && runIdValid) return { action: "stop", runId };
  if (action === "feedback_up" && runIdValid) return { action: "feedback_up", runId };
  if (action === "feedback_down" && runIdValid) return { action: "feedback_down", runId };
  const tag = "tag" in parsed ? parsed.tag : undefined;
  if (
    action === "feedback_tag" &&
    runIdValid &&
    (tag === "incomplete" || tag === "misaligned" || tag === "low_quality")
  ) {
    return { action: "feedback_tag", runId, tag };
  }
  const requirementId = "requirementId" in parsed ? parsed.requirementId : undefined;
  if (
    action === "undo_req_close" &&
    runIdValid &&
    typeof requirementId === "string" &&
    requirementId.length > 0
  ) {
    return { action: "undo_req_close", runId, requirementId };
  }
  const isApproval =
    action === "approve" ||
    action === "approve_always" ||
    action === "reject" ||
    action === "reject_always";
  if (isApproval && runIdValid && callIdValid) {
    return { action, runId, callId };
  }
  if (action === "answer_ask" && runIdValid && callIdValid) {
    return {
      action: "answer_ask",
      runId,
      callId,
      questionId: typeof questionId === "string" ? questionId : "",
      selectedValue: typeof selectedValue === "string" ? selectedValue : "",
    };
  }
  return null;
}

const SEEN_CAP = 512;
const seenEventIds = new Map<string, true>();

export function reserveEventId(eventId: string): boolean {
  if (seenEventIds.has(eventId)) return false;
  seenEventIds.set(eventId, true);
  if (seenEventIds.size > SEEN_CAP) {
    const oldest = seenEventIds.keys().next().value;
    if (oldest !== undefined) seenEventIds.delete(oldest);
  }
  return true;
}

/** Release a reserved event id on transient backend failure so a platform retry
 *  is not silently dropped as a duplicate. */
export function releaseEventId(eventId: string): void {
  seenEventIds.delete(eventId);
}

export interface CardActionDeps {
  db: Database;
  /** Optional operator authorization gate (enforced in production against the
   *  agent's allowlist / group policy so denied group members cannot click
   *  approval/stop/workflow buttons). */
  authorizeOperator?: (input: { chatId: string; operatorId: string }) => Promise<boolean>;
  cancelRun: (runId: string) => Promise<{ error?: unknown }>;
  resolveApproval: (
    runId: string,
    callId: string,
    decision: "allow" | "allow_always" | "deny" | "deny_always",
  ) => Promise<{ error?: unknown }>;
  resolveAsk: (input: {
    runId: string;
    callId: string;
    questionId: string;
    selectedValue: string;
    /** Free-text answer from a form submit (Card JSON 2.0 input element). */
    freeText?: string;
  }) => Promise<{ error?: unknown }>;
  /** Approve/deny a workflow's human node from its own card. */
  resolveWorkflowHuman: (
    executionId: string,
    nodeId: string,
    approved: boolean,
    opts?: { answer?: Record<string, unknown>; label?: string; messageId?: string },
  ) => Promise<{ error?: unknown }>;
  /** ADR 0086: Hand off a parked waiting_human workflow to the host Super Agent / PA. */
  handoffWorkflowHuman?: (
    executionId: string,
    nodeId: string,
    opts?: { messageId?: string },
  ) => Promise<{ error?: unknown }>;
  /** ADR 0086: Replay a workflow execution starting from `fromNodeId`. */
  replayWorkflowNode?: (
    executionId: string,
    fromNodeId: string,
    opts?: { messageId?: string },
  ) => Promise<{ error?: unknown; newExecutionId?: string }>;
  /** Adopt or discard a conversation proposal from its Lark card. */
  resolveProposal?: (
    proposalId: string,
    decision: "adopted" | "discarded",
  ) => Promise<{ error?: unknown }>;
  /** Cancel a queued input (the message only, never the running turn). */
  cancelQueuedInput: (inputId: string) => Promise<{ error?: unknown }>;
  /** Steer a queued input into the running turn (#64). keepIfIdle: if the turn
   *  already ended, the input stays queued for the next turn instead of being
   *  cancelled — the caller's redraw reflects whichever way it went. */
  steerQueuedInput: (inputId: string) => Promise<{ error?: unknown }>;
  /** Record 👍/👎 (or micro-tag) feedback for a completed run card and redraw its footer. */
  submitRunFeedback?: (input: {
    runId: string;
    rating: "up" | "down";
    tag?: RunFeedbackTag;
  }) => Promise<{ error?: unknown }>;
  /** Reopen a Requirement that was auto-archived by a thumbs-up click. */
  reopenRequirement?: (input: {
    runId: string;
    requirementId: string;
  }) => Promise<{ error?: unknown }>;
  log: (message: string) => void;
}

export async function handleCardActionLine(line: string, deps: CardActionDeps): Promise<string> {
  const event = parseCardActionLine(line);
  if (!event) return "unparsed";
  if (!reserveEventId(event.eventId)) return "duplicate";
  const decoded = decodeActionValue(event.actionValue);
  // Card JSON 2.0 form: the typed answer rides `form_value`, while the submit
  // button still carries the identity in its `value` (both carriers exist on
  // purpose — a submit may strip either one).
  const typedAnswer = event.formValue?.answer?.trim();
  const action: RunCardAction | null =
    decoded?.action === "answer_ask" && typedAnswer && typedAnswer.length > 0
      ? { ...decoded, freeText: typedAnswer }
      : decoded;
  if (!action && event.formValue && Object.keys(event.formValue).length > 0) {
    // Probe: a form submit whose identity we could not read. Log the shape so
    // the wire format is learned from the real callback instead of guessed.
    deps.log(
      `card form submit without identity: tag=${event.actionTag} name=${event.actionName ?? "?"} fields=${Object.keys(event.formValue).join(",")}`,
    );
    return "unparsed-form";
  }
  if (!action) {
    deps.log(`card action ignored: tag=${event.actionTag} value=${event.actionValue.slice(0, 80)}`);
    return "ignored";
  }
  if (deps.authorizeOperator) {
    const allowed = await deps
      .authorizeOperator({ chatId: event.chatId, operatorId: event.operatorId })
      .catch(() => false);
    if (!allowed) {
      releaseEventId(event.eventId);
      deps.log(
        `card action unauthorized: operator=${event.operatorId} chat=${event.chatId} action=${action.action}`,
      );
      return "unauthorized";
    }
  }
  // Workflow human-task buttons validate card/chat/execution ownership against
  // the local `workflow_card` table (same trust boundary as run_card/input_card).
  if (action.action === "workflow_human") {
    const wfCard = getWorkflowCardByLarkMessage(deps.db, event.messageId);
    if (
      !wfCard ||
      wfCard.larkChatId !== event.chatId ||
      wfCard.executionId !== action.executionId
    ) {
      deps.log(
        `card workflow-human rejected: operator=${event.operatorId} msg=${event.messageId} chat=${event.chatId} exec=${action.executionId} (no matching workflow card)`,
      );
      return "rejected";
    }
    deps.log(
      `card workflow-human: operator=${event.operatorId} exec=${action.executionId} node=${action.nodeId} approved=${action.approved}${action.label ? ` label=${action.label}` : ""}`,
    );
    const { error } = await deps.resolveWorkflowHuman(
      action.executionId,
      action.nodeId,
      action.approved,
      {
        ...(action.answer ? { answer: action.answer } : {}),
        ...(action.label ? { label: action.label } : {}),
        messageId: event.messageId,
      },
    );
    if (error) {
      releaseEventId(event.eventId);
      deps.log(`card workflow-human failed: ${JSON.stringify(error).slice(0, 120)}`);
      return "workflow-human-failed";
    }
    return "workflow-human-resolved";
  }
  if (action.action === "workflow_handoff") {
    const wfCard = getWorkflowCardByLarkMessage(deps.db, event.messageId);
    if (
      !wfCard ||
      wfCard.larkChatId !== event.chatId ||
      wfCard.executionId !== action.executionId
    ) {
      deps.log(
        `card workflow-handoff rejected: operator=${event.operatorId} msg=${event.messageId} chat=${event.chatId} exec=${action.executionId} (no matching workflow card)`,
      );
      return "rejected";
    }
    if (!deps.handoffWorkflowHuman) return "workflow-handoff-failed";
    deps.log(
      `card workflow-handoff: operator=${event.operatorId} exec=${action.executionId} node=${action.nodeId}`,
    );
    const { error } = await deps.handoffWorkflowHuman(action.executionId, action.nodeId, {
      messageId: event.messageId,
    });
    if (error) {
      releaseEventId(event.eventId);
      deps.log(`card workflow-handoff failed: ${JSON.stringify(error).slice(0, 120)}`);
      return "workflow-handoff-failed";
    }
    return "workflow-handed-off";
  }
  if (action.action === "workflow_replay") {
    const wfCard = getWorkflowCardByLarkMessage(deps.db, event.messageId);
    if (
      !wfCard ||
      wfCard.larkChatId !== event.chatId ||
      wfCard.executionId !== action.executionId
    ) {
      deps.log(
        `card workflow-replay rejected: operator=${event.operatorId} msg=${event.messageId} chat=${event.chatId} exec=${action.executionId} (no matching workflow card)`,
      );
      return "rejected";
    }
    if (!deps.replayWorkflowNode) return "workflow-replay-failed";
    deps.log(
      `card workflow-replay: operator=${event.operatorId} exec=${action.executionId} from=${action.fromNodeId}`,
    );
    const { error } = await deps.replayWorkflowNode(action.executionId, action.fromNodeId, {
      messageId: event.messageId,
    });
    if (error) {
      releaseEventId(event.eventId);
      deps.log(`card workflow-replay failed: ${JSON.stringify(error).slice(0, 120)}`);
      return "workflow-replay-failed";
    }
    return "workflow-replayed";
  }
  // Proposal cards validate card/chat/proposal ownership against the local
  // `proposal_card` table (same trust boundary as `workflow_card` / `run_card`).
  if (action.action === "proposal_decision") {
    const pCard = getProposalCardByLarkMessage(deps.db, event.messageId);
    if (!pCard || pCard.larkChatId !== event.chatId || pCard.proposalId !== action.proposalId) {
      deps.log(
        `card proposal rejected: operator=${event.operatorId} msg=${event.messageId} chat=${event.chatId} proposal=${action.proposalId} (no matching proposal card)`,
      );
      return "rejected";
    }
    if (!deps.resolveProposal) {
      return "proposal-failed";
    }
    deps.log(
      `card proposal decision: operator=${event.operatorId} proposal=${action.proposalId} decision=${action.decision}`,
    );
    const { error } = await deps.resolveProposal(action.proposalId, action.decision);
    if (error) {
      releaseEventId(event.eventId);
      deps.log(`card proposal decision failed: ${JSON.stringify(error).slice(0, 120)}`);
      return "proposal-failed";
    }
    return action.decision === "adopted" ? "proposal-adopted" : "proposal-discarded";
  }
  if (action.action === "cancel_input") {
    const queued = getInputCardByLarkMessage(deps.db, event.messageId);
    if (!queued || queued.larkChatId !== event.chatId || queued.inputId !== action.inputId) {
      deps.log(
        `card action rejected: operator=${event.operatorId} msg=${event.messageId} input=${action.inputId} (no queued card)`,
      );
      return "rejected";
    }
    const { error } = await deps.cancelQueuedInput(action.inputId);
    if (error) {
      releaseEventId(event.eventId);
      deps.log(
        `card action input-cancel failed: input=${action.inputId} ${JSON.stringify(error).slice(0, 120)}`,
      );
      return "cancel-failed";
    }
    return "input-cancelled";
  }
  if (action.action === "steer_input") {
    // Same validation as the cancel control: a waiting message has no run
    // card, so the callback's message must be the one carrying its card.
    const queued = getInputCardByLarkMessage(deps.db, event.messageId);
    if (!queued || queued.larkChatId !== event.chatId || queued.inputId !== action.inputId) {
      deps.log(
        `card action rejected: operator=${event.operatorId} msg=${event.messageId} input=${action.inputId} (no queued card)`,
      );
      return "rejected";
    }
    const { error } = await deps.steerQueuedInput(action.inputId);
    if (error) {
      releaseEventId(event.eventId);
      // Not injected — most often the turn ended first; with keepIfIdle the
      // message is still queued, and the card says so wherever it was redrawn.
      deps.log(
        `card action input-steer failed: input=${action.inputId} ${JSON.stringify(error).slice(0, 120)}`,
      );
      return "steer-failed";
    }
    return "input-steered";
  }
  // Post-completion subtle feedback & undo-archive actions validate against ANY
  // run_card row (including terminal "completed" cards) for this chat + runId.
  if (
    action.action === "feedback_up" ||
    action.action === "feedback_down" ||
    action.action === "feedback_tag" ||
    action.action === "undo_req_close"
  ) {
    const terminalCard = getRunCardByLarkMessage(deps.db, event.messageId);
    if (
      !terminalCard ||
      terminalCard.larkChatId !== event.chatId ||
      terminalCard.runId !== action.runId
    ) {
      deps.log(
        `card feedback rejected: operator=${event.operatorId} msg=${event.messageId} chat=${event.chatId} run=${action.runId} (no matching card)`,
      );
      return "rejected";
    }
    if (action.action === "undo_req_close") {
      if (!deps.reopenRequirement) return "feedback-failed";
      const { error } = await deps.reopenRequirement({
        runId: action.runId,
        requirementId: action.requirementId,
      });
      if (error) {
        releaseEventId(event.eventId);
        deps.log(
          `card undo-req-close failed: run=${action.runId} req=${action.requirementId} ${JSON.stringify(error).slice(0, 120)}`,
        );
        return "feedback-failed";
      }
      return "req-reopened";
    }
    if (!deps.submitRunFeedback) return "feedback-failed";
    const rating = action.action === "feedback_up" ? "up" : "down";
    const tag = action.action === "feedback_tag" ? action.tag : undefined;
    const { error } = await deps.submitRunFeedback({
      runId: action.runId,
      rating,
      ...(tag ? { tag } : {}),
    });
    if (error) {
      releaseEventId(event.eventId);
      deps.log(
        `card feedback failed: run=${action.runId} action=${action.action} ${JSON.stringify(error).slice(0, 120)}`,
      );
      return "feedback-failed";
    }
    return action.action === "feedback_up"
      ? "feedback-up"
      : action.action === "feedback_tag"
        ? "feedback-tagged"
        : "feedback-down";
  }
  const card = getActiveRunCardByLarkMessage(deps.db, event.messageId);
  const chatMatches = card?.larkChatId === event.chatId;
  const runMatches = card?.runId === action.runId;
  if (!card || !chatMatches || !runMatches) {
    deps.log(
      `card action rejected: operator=${event.operatorId} msg=${event.messageId} chat=${event.chatId} run=${action.runId}` +
        (card ? "" : " (no active card)"),
    );
    return "rejected";
  }
  if (action.action === "stop") {
    const { error } = await deps.cancelRun(action.runId);
    if (error) {
      releaseEventId(event.eventId);
      deps.log(
        `card action cancel failed: run=${action.runId} ${JSON.stringify(error).slice(0, 120)}`,
      );
      return "cancel-failed";
    }
    return "stopped";
  }
  if (action.action === "answer_ask") {
    const { error } = await deps.resolveAsk({
      runId: action.runId,
      callId: action.callId,
      questionId: action.questionId,
      selectedValue: action.selectedValue,
      freeText: action.freeText,
    });
    if (error) {
      releaseEventId(event.eventId);
      deps.log(
        `card action ask failed: run=${action.runId} ${JSON.stringify(error).slice(0, 120)}`,
      );
      return "ask-failed";
    }
    return "answered";
  }
  const decision =
    action.action === "approve"
      ? "allow"
      : action.action === "approve_always"
        ? "allow_always"
        : action.action === "reject_always"
          ? "deny_always"
          : "deny";
  const { error } = await deps.resolveApproval(action.runId, action.callId, decision);
  if (error) {
    releaseEventId(event.eventId);
    deps.log(
      `card action approval failed: run=${action.runId} ${JSON.stringify(error).slice(0, 120)}`,
    );
    return "approval-failed";
  }
  return action.action === "approve"
    ? "approved"
    : action.action === "approve_always"
      ? "approved-always"
      : action.action === "reject_always"
        ? "rejected-always"
        : "denied";
}
