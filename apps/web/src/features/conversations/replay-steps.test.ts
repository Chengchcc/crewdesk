import { describe, expect, test } from "bun:test";
import type { UiItem } from "@/lib/conversation-reducer";
import { buildReplayFrames, resolveRewindTarget } from "./replay-steps";

function humanMsg(seq: number, text: string, undone?: boolean): UiItem {
  return {
    kind: "message",
    id: `m-${seq}`,
    seq,
    undone,
    sender: { memberId: "u1", kind: "human" },
    content: { id: `m-${seq}`, role: "user", blocks: [{ type: "text", text }] } as never,
  };
}

function agentMsg(seq: number, text: string, dispatchTo?: string): UiItem {
  return {
    kind: "message",
    id: `m-${seq}`,
    seq,
    ...(dispatchTo ? { dispatchTo: { conversationId: dispatchTo } } : {}),
    sender: { memberId: "a1", kind: "agent", agentId: "default" },
    content: { id: `m-${seq}`, role: "assistant", blocks: [{ type: "text", text }] } as never,
  };
}

describe("replay-steps", () => {
  test("buildReplayFrames filters undone entries and tracks dispatch flags", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Start long task"),
      agentMsg(2, "Plan looks good"),
      humanMsg(3, "Undone prompt", true),
      agentMsg(4, "Dispatched wrong worker", "child-1"),
    ]);

    expect(frames.map((f) => [f.step, f.seq, f.kind, f.hadDispatch])).toEqual([
      [1, 1, "human", false],
      [2, 2, "agent", false],
      [3, 4, "agent", true],
    ]);
  });

  test("resolveRewindTarget on human step replaces that prompt and detects later dispatch", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Design artifact GC"),
      agentMsg(2, "OK"),
      humanMsg(3, "Delete everything older than 1 day"),
      agentMsg(4, "Dispatched coder", "child-2"),
    ]);

    const target = resolveRewindTarget(frames, 3);
    expect(target).toEqual({
      fromSeq: 3,
      inclusive: false,
      isUserMessage: true,
      initialDraft: "Delete everything older than 1 day",
      keptSteps: 2,
      droppedSteps: 2,
      hadDispatchAfter: true,
    });
  });

  test("resolveRewindTarget on assistant step keeps up to that step (inclusive) and drops wrong tail", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Design artifact GC"),
      agentMsg(2, "Understood, step 1 done"),
      agentMsg(3, "Wrong assumption and dispatched coder", "child-3"),
    ]);

    const target = resolveRewindTarget(frames, 2);
    expect(target).toEqual({
      fromSeq: 2,
      inclusive: true,
      isUserMessage: false,
      initialDraft: "",
      keptSteps: 2,
      droppedSteps: 1,
      hadDispatchAfter: true,
    });
  });
});
