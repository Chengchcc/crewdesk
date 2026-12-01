import { describe, expect, test } from "bun:test";
import type { Tool } from "@chengchenccc/message";
import { createStreamTimeoutGuard, toPluginTool } from "./run-runtime.js";

/** The native→runtime adaptation is where an optional field goes missing
 *  without a single typecheck complaint: PluginTool is a separate
 *  declaration, so anything this function forgets to copy simply vanishes
 *  from the tool the loop actually sees. */
describe("toPluginTool", () => {
  test("carries the activity declaration and the other optionals through", () => {
    const native: Tool = {
      name: "bash",
      description: "run a command",
      inputSchema: { type: "object" },
      executionMode: "serial",
      describeStart: () => "正在执行：bun test",
      execute: () => ({ content: "ok" }),
    };
    const adapted = toPluginTool(native);
    expect(adapted.name).toBe("bash");
    expect(adapted.description).toBe("run a command");
    expect(adapted.inputSchema).toEqual({ type: "object" });
    expect(adapted.executionMode).toBe("serial");
    expect(adapted.describeStart?.({ command: "bun test" })).toBe("正在执行：bun test");
  });

  test("a tool without a declaration adapts with none (no invention)", () => {
    const native: Tool = {
      name: "mcp__github__create_issue",
      description: "create an issue",
      inputSchema: { type: "object" },
      execute: () => ({ content: "ok" }),
    };
    const adapted = toPluginTool(native);
    expect(adapted.describeStart).toBeUndefined();
  });

  test("the adapted execute normalizes a sync result", async () => {
    const native: Tool = {
      name: "sync",
      description: "sync tool",
      inputSchema: { type: "object" },
      execute: () => ({ content: "sync-result" }),
    };
    const result = await toPluginTool(native).execute({});
    expect(result).toEqual({ content: "sync-result" });
  });
});

describe("createStreamTimeoutGuard", () => {
  test("touch() resets the idle deadline so healthy streams survive past idleTimeoutMs", async () => {
    const guard = createStreamTimeoutGuard(undefined, 40, 500);
    try {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 20));
        guard.touch();
        expect(guard.combined.aborted).toBe(false);
      }
    } finally {
      guard.dispose();
    }
  });

  test("aborts with idle reason when no chunks arrive", async () => {
    const guard = createStreamTimeoutGuard(undefined, 30, 500);
    try {
      await new Promise((r) => setTimeout(r, 60));
      expect(guard.timeoutSignal.aborted).toBe(true);
      expect(String((guard.timeoutSignal.reason as Error)?.message ?? "")).toContain(
        "without output",
      );
    } finally {
      guard.dispose();
    }
  });

  test("aborts with wall-clock reason when total duration exceeds wallClockMs", async () => {
    const guard = createStreamTimeoutGuard(undefined, 200, 40);
    try {
      await new Promise((r) => setTimeout(r, 70));
      expect(guard.timeoutSignal.aborted).toBe(true);
      expect(String((guard.timeoutSignal.reason as Error)?.message ?? "")).toContain(
        "wall-clock cap",
      );
    } finally {
      guard.dispose();
    }
  });
});
