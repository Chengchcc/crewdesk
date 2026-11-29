import { extractText } from "@chengchenccc/message";
import type { UiItem } from "@/lib/conversation-reducer";

export interface ReplayFrame {
  /** 1-based step index for display ("3 / 12"). */
  readonly step: number;
  readonly item: UiItem;
  /** Ledger seq of this frame (or latest preceding message seq for non-message items). */
  readonly seq: number;
  readonly kind: "human" | "agent" | "ask" | "notice";
  readonly preview: string;
  readonly hadDispatch: boolean;
  /** Suggested demo auto-advance duration at 1x speed (ms). */
  readonly durationMs: number;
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

/** Build ordered demo-playback frames from a conversation's timeline items,
 *  filtering out soft-deleted (`undone`) messages. */
export function buildReplayFrames(items: readonly UiItem[]): ReplayFrame[] {
  const frames: ReplayFrame[] = [];
  let lastSeq = 0;

  for (const item of items) {
    if (item.kind === "message" && item.undone) continue;

    if (item.kind === "message") {
      if (item.seq > 0) lastSeq = item.seq;
      const text = extractText(item.content).trim();
      const hadDispatch =
        Boolean(item.dispatchTo) ||
        (item.content.blocks ?? []).some((b) => b.type === "tool_use" && b.name === "dispatch");
      const kind = item.sender.kind === "human" ? "human" : "agent";
      const preview = text.slice(0, 72) || (hadDispatch ? "Dispatched worker" : "…");
      const durationMs = Math.min(3600, Math.max(1200, 900 + text.length * 14));
      frames.push({
        step: frames.length + 1,
        item,
        seq: item.seq > 0 ? item.seq : lastSeq,
        kind,
        preview,
        hadDispatch,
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
      durationMs: 1100,
    });
  }

  return frames;
}

/** Compute the clean fork/replay cut parameters when rewinding at a 1-based step.
 *  - On a human message: replaces that message (`inclusive: false`, `fromSeq = frame.seq`)
 *    and pre-fills the editor with the original prompt so the user can edit and resend.
 *  - On an agent/ask/notice step: keeps everything through `frame.seq` (`inclusive: true`)
 *    and drops all subsequent polluted turns so the user can issue a corrected instruction. */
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
