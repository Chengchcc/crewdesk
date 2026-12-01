import { afterEach, describe, expect, test } from "bun:test";
import { acpMcpCall } from "./acp-protocol.js";

describe("acpMcpCall human-wait timeout exemption", () => {
  const prevTimeout = process.env.OMA_MCP_TIMEOUT_MS;

  afterEach(() => {
    if (prevTimeout === undefined) delete process.env.OMA_MCP_TIMEOUT_MS;
    else process.env.OMA_MCP_TIMEOUT_MS = prevTimeout;
  });

  test("ask_question waits past OMA_MCP_TIMEOUT_MS while generic tools still time out", async () => {
    process.env.OMA_MCP_TIMEOUT_MS = "40";
    const slowClient = {
      request: async () => {
        await Bun.sleep(90);
        return { result: { result: { content: [{ type: "text", text: "answered" }] } } };
      },
    };

    // Generic tool hits the 40ms timeout.
    await expect(
      acpMcpCall(slowClient as never, "s1", "tools/call", { name: "wiki_search", arguments: {} }),
    ).rejects.toThrow(/timed out after 40ms/);

    // ask_question waits indefinitely past 40ms and resolves when the human answers.
    const res = await acpMcpCall(slowClient as never, "s1", "tools/call", {
      name: "ask_question",
      arguments: { questions: [] },
    });
    expect(res).toEqual({ content: [{ type: "text", text: "answered" }] });

    // AbortSignal still cancels a parked ask_question promptly.
    const ac = new AbortController();
    const parked = acpMcpCall(
      { request: () => new Promise(() => {}) } as never,
      "s1",
      "tools/call",
      { name: "mcp__product-tools__ask_question", arguments: {} },
      ac.signal,
    );
    setTimeout(() => ac.abort(), 15);
    await expect(parked).rejects.toThrow(/aborted/);
  });
});
