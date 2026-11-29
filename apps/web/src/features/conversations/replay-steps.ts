import { extractText } from "@chengchenccc/message";
import type { UiItem } from "@/lib/conversation-reducer";

export interface ReplayFrame {
  /** 1-based step index for display ("3 / 12"). */
  readonly step: number;
  readonly item: UiItem;
  /** Ledger seq of this frame (or latest preceding message seq for non-message items). */
  readonly seq: number;
  readonly kind: "human" | "agent" | "tool" | "ask" | "notice";
  readonly preview: string;
  readonly hadDispatch: boolean;
  readonly hasToolError: boolean;
  /** Suggested demo auto-advance duration at 1x speed (ms). */
  readonly durationMs: number;
}

export interface ReplayToolResult {
  readonly key: string;
  readonly seq: number;
  readonly step: number;
  readonly toolUseId: string;
  readonly toolName: string;
  readonly content: string;
  readonly isError: boolean;
}

export interface RewindTarget {
  readonly fromSeq: number;
  readonly inclusive: boolean;
  readonly isUserMessage: boolean;
  readonly initialDraft: string;
  readonly keptSteps: number;
  readonly droppedSteps: number;
  readonly hadDispatchAfter: boolean;
}

function unwrapToolContent(raw: unknown): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed) as { content?: unknown };
        if (typeof parsed.content === "string") return parsed.content;
      } catch {
        /* keep raw string */
      }
    }
    return raw;
  }
  if (
    raw &&
    typeof raw === "object" &&
    typeof (raw as { content?: unknown }).content === "string"
  ) {
    return (raw as { content: string }).content;
  }
  return JSON.stringify(raw ?? "");
}

function summarizeToolBlocks(
  blocks: readonly unknown[],
  toolNameById: ReadonlyMap<string, string>,
): { preview: string; isToolResultOnly: boolean; hasToolError: boolean } {
  let hasToolResult = false;
  let hasToolError = false;
  let hasOtherText = false;
  const parts: string[] = [];

  for (const raw of blocks) {
    if (!raw || typeof raw !== "object") continue;
    const b = raw as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
      hasOtherText = true;
    } else if (b.type === "tool_use" && typeof b.name === "string") {
      parts.push(`[${b.name}]`);
    } else if (b.type === "tool_result" && typeof b.tool_use_id === "string") {
      hasToolResult = true;
      const err = b.is_error === true;
      if (err) hasToolError = true;
      const name = toolNameById.get(b.tool_use_id) ?? b.tool_use_id;
      const contentStr = unwrapToolContent(b.content).trim().slice(0, 48);
      parts.push(`${err ? "✕ " : ""}${name}${contentStr ? `: ${contentStr}` : ""}`);
    }
  }

  return {
    preview: parts.join(" · ").slice(0, 72),
    isToolResultOnly: hasToolResult && !hasOtherText,
    hasToolError,
  };
}

/** Build ordered demo-playback frames from a conversation's timeline items,
 *  filtering out soft-deleted (`undone`) messages. */
export function buildReplayFrames(items: readonly UiItem[]): ReplayFrame[] {
  const frames: ReplayFrame[] = [];
  const toolNameById = new Map<string, string>();
  let lastSeq = 0;

  for (const item of items) {
    if (item.kind === "message" && item.undone) continue;

    if (item.kind === "message") {
      if (item.seq > 0) lastSeq = item.seq;
      const blocks = Array.isArray(item.content.blocks) ? item.content.blocks : [];
      for (const b of blocks) {
        if (b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string") {
          toolNameById.set(b.id, b.name);
        }
      }
      const text = extractText(item.content).trim();
      const toolInfo = summarizeToolBlocks(blocks, toolNameById);
      const hadDispatch =
        Boolean(item.dispatchTo) ||
        blocks.some((b) => b.type === "tool_use" && b.name === "dispatch");
      const kind: ReplayFrame["kind"] =
        item.sender.kind === "human" ? "human" : toolInfo.isToolResultOnly ? "tool" : "agent";
      const preview =
        text.slice(0, 72) || toolInfo.preview || (hadDispatch ? "Dispatched worker" : "…");
      const durationMs = Math.min(3600, Math.max(1100, 900 + text.length * 14));
      frames.push({
        step: frames.length + 1,
        item,
        seq: item.seq > 0 ? item.seq : lastSeq,
        kind,
        preview,
        hadDispatch,
        hasToolError: toolInfo.hasToolError,
        durationMs,
      });
      continue;
    }

    if (item.kind === "ask") {
      frames.push({
        step: frames.length + 1,
        item,
        seq: lastSeq,
        kind: "ask",
        preview: "Question card",
        hadDispatch: false,
        hasToolError: false,
        durationMs: 1800,
      });
      continue;
    }

    frames.push({
      step: frames.length + 1,
      item,
      seq: lastSeq,
      kind: "notice",
      preview: item.text.slice(0, 72),
      hadDispatch: false,
      hasToolError: false,
      durationMs: 1100,
    });
  }

  return frames;
}

/** Collect every editable `tool_result` block within frames `1..upToStep`,
 *  ordered newest-first so the tool at the paused step appears at the top. */
export function extractReplayToolResults(
  frames: readonly ReplayFrame[],
  upToStep: number,
): ReplayToolResult[] {
  const limit = Math.min(frames.length, Math.max(0, upToStep));
  const toolNameById = new Map<string, string>();
  const collected: ReplayToolResult[] = [];

  for (let i = 0; i < limit; i++) {
    const frame = frames[i]!;
    if (frame.item.kind !== "message" || frame.seq <= 0) continue;
    const blocks = Array.isArray(frame.item.content.blocks) ? frame.item.content.blocks : [];
    for (const b of blocks) {
      if (b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string") {
        toolNameById.set(b.id, b.name);
      } else if (b.type === "tool_result" && typeof b.tool_use_id === "string") {
        const content = unwrapToolContent(b.content);
        collected.push({
          key: `${frame.seq}:${b.tool_use_id}`,
          seq: frame.seq,
          step: frame.step,
          toolUseId: b.tool_use_id,
          toolName: toolNameById.get(b.tool_use_id) ?? b.tool_use_id,
          content,
          isError: b.is_error === true,
        });
      }
    }
  }

  return collected.reverse();
}

/** Compute the clean fork/replay cut parameters when rewinding at a 1-based step.
 *  - On a human message: replaces that message (`inclusive: false`, `fromSeq = frame.seq`)
 *    and pre-fills the editor with the original prompt so the user can edit and resend.
 *  - On an agent/tool/ask/notice step: keeps everything through `frame.seq` (`inclusive: true`)
 *    and drops all subsequent polluted turns so the user can issue a corrected instruction
 *    (and optionally override any `tool_result` blocks in the kept prefix). */
export function resolveRewindTarget(
  frames: readonly ReplayFrame[],
  currentStep: number,
): RewindTarget | null {
  if (frames.length === 0) return null;
  const clamped = Math.min(frames.length, Math.max(1, currentStep));
  const frame = frames[clamped - 1]!;
  if (frame.seq <= 0) return null;

  const isUserMessage = frame.kind === "human" && frame.item.kind === "message";
  const keptSteps = isUserMessage ? clamped - 1 : clamped;
  const droppedSteps = Math.max(0, frames.length - keptSteps);
  const laterFrames = frames.slice(keptSteps);
  const hadDispatchAfter = laterFrames.some((f) => f.hadDispatch);

  return {
    fromSeq: frame.seq,
    inclusive: !isUserMessage,
    isUserMessage,
    initialDraft:
      isUserMessage && frame.item.kind === "message" ? extractText(frame.item.content) : "",
    keptSteps,
    droppedSteps,
    hadDispatchAfter,
  };
}

/** Returns the assistant Markdown body when a replay frame is eligible for
 *  progressive streaming reveal during playback (agent text replies, not pure
 *  tool-call / tool-result / human / notice frames). */
export function replayStreamableText(frame: ReplayFrame | null | undefined): string | null {
  if (frame?.kind !== "agent" || frame.item.kind !== "message") return null;
  if (frame.item.sender.kind !== "agent") return null;
  const fullText = extractText(frame.item.content);
  return fullText.trim().length > 0 ? fullText : null;
}

/** Produce a streaming-state copy of a replay message with its visible text
 *  truncated to `revealedChars` so `MessageBubble` / `StreamingMarkdown` render
 *  progressive Markdown during replay playback. */
export function sliceReplayItemForStreaming(item: UiItem, revealedChars: number): UiItem {
  if (item.kind !== "message" || !Number.isFinite(revealedChars)) return item;
  const fullText = extractText(item.content);
  if (revealedChars >= fullText.length) return item;
  const limit = Math.max(0, Math.floor(revealedChars));

  if (Array.isArray(item.content.blocks)) {
    let remaining = limit;
    const nextBlocks = item.content.blocks.map((block) => {
      if (block.type !== "text") return block;
      if (remaining <= 0) return { ...block, text: "" };
      if (block.text.length <= remaining) {
        remaining -= block.text.length;
        return block;
      }
      const sliced = block.text.slice(0, remaining);
      remaining = 0;
      return { ...block, text: sliced };
    });
    return {
      ...item,
      content: {
        ...item.content,
        ...(item.content.text !== undefined ? { text: fullText.slice(0, limit) } : {}),
        blocks: nextBlocks,
        state: "streaming",
      },
    };
  }

  return {
    ...item,
    content: {
      ...item.content,
      text: fullText.slice(0, limit),
      state: "streaming",
    },
  };
}
