import { describe, expect, test } from "bun:test";
import type { UiItem } from "@/lib/conversation-reducer";
import {
  buildGoldenSuiteFromTurns,
  defaultGoldenSuiteId,
  extractConversationTurns,
} from "./golden-extract";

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
  opts?: { dispatchTo?: string; toolName?: string },
): UiItem {
  const blocks: unknown[] = [];
  if (opts?.toolName) {
    blocks.push({ type: "tool_use", id: `t-${seq}`, name: opts.toolName, input: {} });
  }
  if (text) blocks.push({ type: "text", text });
  return {
    kind: "message",
    id: `m-${seq}`,
    seq,
    ...(opts?.dispatchTo ? { dispatchTo: { conversationId: opts.dispatchTo } } : {}),
    sender: { memberId: "a1", kind: "agent", agentId: "default" },
    content: { id: `m-${seq}`, role: "assistant", blocks } as never,
  };
}

describe("golden-extract", () => {
  test("extractConversationTurns pairs human prompts with agent replies and detects dispatch/ask", () => {
    const items: UiItem[] = [
      humanMsg(1, "hello"),
      agentMsg(2, "Hi, how can I help?"),
      humanMsg(3, "undone message", true),
      humanMsg(4, "Fix the login spinner bug"),
      { kind: "ask", id: "ask-1", ask: { callId: "c1", questions: [] } },
      agentMsg(5, "Which project should I inspect?"),
      humanMsg(6, "It is my-agent-team, please fix it"),
      agentMsg(7, "Dispatched to Coder", { dispatchTo: "child-room-1" }),
    ];

    const turns = extractConversationTurns(items);
    expect(turns).toHaveLength(3);
    expect(turns[0]).toMatchObject({
      seq: 1,
      userText: "hello",
      hadDispatch: false,
      hadAsk: false,
    });
    expect(turns[1]).toMatchObject({
      seq: 4,
      userText: "Fix the login spinner bug",
      hadAsk: true,
      hadDispatch: false,
    });
    expect(turns[2]).toMatchObject({
      seq: 6,
      hadDispatch: true,
    });
  });

  test("buildGoldenSuiteFromTurns builds a positive routing golden suite from multiple chat turns", () => {
    const turns = extractConversationTurns([
      humanMsg(1, "What does ECONNREFUSED mean?"),
      agentMsg(2, "No process is listening on that port."),
      humanMsg(3, "Refactor packages/ai"),
      agentMsg(4, "Dispatched to Coder", { dispatchTo: "c-1" }),
    ]);

    const res = buildGoldenSuiteFromTurns({
      conversationId: "conv1234567890",
      turns,
      selectedIds: [turns[0]!.id, turns[1]!.id],
      mode: "positive",
      existingSuite: null,
      newSuiteId: defaultGoldenSuiteId("agent", "default"),
      newSuiteName: "PA Golden Set",
      targetKind: "agent",
      targetRef: "default",
      expectedContains: "",
      forbiddenContains: "Internal server error",
    });

    expect(res.suiteId).toBe("agent-default-golden");
    expect(res.addedCount).toBe(2);
    const cases = res.payload.cases as Array<{
      id: string;
      graders: Array<Record<string, unknown>>;
    }>;
    expect(cases[0]!.graders).toContainEqual({ type: "tool_forbidden", toolName: "dispatch" });
    expect(cases[1]!.graders).toContainEqual({
      type: "tool_called",
      toolName: "dispatch",
      minCalls: 1,
    });
  });
});
