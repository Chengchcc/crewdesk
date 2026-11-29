import { describe, expect, test } from "bun:test";
import type { UiItem } from "@/lib/conversation-reducer";
import {
  buildReplayFrames,
  extractReplayToolResults,
  replayStreamableText,
  resolveRewindTarget,
  sliceReplayItemForStreaming,
} from "./replay-steps";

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

function agentMsg(
  seq: number,
  text: string,
  opts?: { dispatchTo?: string; blocks?: unknown[] },
): UiItem {
  const blocks = opts?.blocks ?? (text ? [{ type: "text", text }] : []);
  return {
    kind: "message",
    id: `m-${seq}`,
    seq,
    ...(opts?.dispatchTo ? { dispatchTo: { conversationId: opts.dispatchTo } } : {}),
    sender: { memberId: "a1", kind: "agent", agentId: "default" },
    content: { id: `m-${seq}`, role: "assistant", blocks } as never,
  };
}

describe("replay-steps", () => {
  test("buildReplayFrames filters undone entries and tracks dispatch & tool error flags", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Start long task"),
      agentMsg(2, "", {
        blocks: [{ type: "tool_use", id: "call-1", name: "read_file", input: { path: "a.ts" } }],
      }),
      agentMsg(3, "", {
        blocks: [{ type: "tool_result", tool_use_id: "call-1", content: "ENOENT", is_error: true }],
      }),
      humanMsg(4, "Undone prompt", true),
      agentMsg(5, "Dispatched wrong worker", { dispatchTo: "child-1" }),
    ]);

    expect(frames.map((f) => [f.step, f.seq, f.kind, f.hadDispatch, f.hasToolError])).toEqual([
      [1, 1, "human", false, false],
      [2, 2, "agent", false, false],
      [3, 3, "tool", false, true],
      [4, 5, "agent", true, false],
    ]);
    expect(frames[2]!.preview).toContain("read_file");
  });

  test("extractReplayToolResults pairs tool_use names and lists editable results newest-first", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Check deploy status"),
      agentMsg(2, "", {
        blocks: [{ type: "tool_use", id: "t1", name: "bash", input: { cmd: "status" } }],
      }),
      agentMsg(3, "", {
        blocks: [
          { type: "tool_result", tool_use_id: "t1", content: "502 Bad Gateway", is_error: true },
        ],
      }),
      agentMsg(4, "Deploy looks broken"),
    ]);

    const tools = extractReplayToolResults(frames, 3);
    expect(tools).toEqual([
      {
        key: "3:t1",
        seq: 3,
        step: 3,
        toolUseId: "t1",
        toolName: "bash",
        content: "502 Bad Gateway",
        isError: true,
      },
    ]);
  });

  test("resolveRewindTarget on human step replaces that prompt and detects later dispatch", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Design artifact GC"),
      agentMsg(2, "OK"),
      humanMsg(3, "Delete everything older than 1 day"),
      agentMsg(4, "Dispatched coder", { dispatchTo: "child-2" }),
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

  test("resolveRewindTarget on tool/assistant step keeps up to that step (inclusive)", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Design artifact GC"),
      agentMsg(2, "Understood, step 1 done"),
      agentMsg(3, "Wrong assumption and dispatched coder", { dispatchTo: "child-3" }),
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

  test("replayStreamableText selects assistant text replies and ignores human/tool frames", () => {
    const frames = buildReplayFrames([
      humanMsg(1, "Analyze screenshot"),
      agentMsg(2, "", {
        blocks: [{ type: "tool_use", id: "c1", name: "resource_read", input: {} }],
      }),
      agentMsg(3, "", {
        blocks: [{ type: "tool_result", tool_use_id: "c1", content: "ok" }],
      }),
      agentMsg(4, "## Findings\n\n- Item A\n- Item B"),
    ]);

    expect(replayStreamableText(frames[0])).toBeNull();
    expect(replayStreamableText(frames[1])).toBeNull();
    expect(replayStreamableText(frames[2])).toBeNull();
    expect(replayStreamableText(frames[3])).toBe("## Findings\n\n- Item A\n- Item B");
  });

  test("sliceReplayItemForStreaming progressively slices text blocks and sets streaming state", () => {
    const full = agentMsg(4, "## Findings\n\n- Item A\n- Item B");
    const partial = sliceReplayItemForStreaming(full, 11);
    expect(partial.kind).toBe("message");
    if (partial.kind === "message") {
      expect(partial.content.state).toBe("streaming");
      expect(partial.content.blocks).toEqual([{ type: "text", text: "## Findings" }]);
    }

    const done = sliceReplayItemForStreaming(full, 999);
    expect(done).toBe(full);
  });
});
