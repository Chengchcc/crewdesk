import { describe, expect, test } from "bun:test";
import { buildOpsDigest, diagnoseRun, diagnoseRunHeuristically } from "./diagnose.js";
import type { RunTraceBundle, RuntimeOpsStore } from "./store.js";

function makeTrace(
  overrides?: Partial<RunTraceBundle["tree"]>,
  toolPayloads?: RunTraceBundle["toolPayloads"],
): RunTraceBundle {
  return {
    rootRunId: "run-1",
    focusRunId: "run-1",
    tree: {
      runId: "run-1",
      parentRunId: null,
      conversationId: "conv-1",
      agentId: "front",
      status: "failed",
      modelId: "deepseek/deepseek-v4-pro",
      authorization: "user",
      createdAt: 1000,
      terminalAt: 12_000,
      durationMs: 11_000,
      activeDurationMs: 11_000,
      humanWaitMs: 0,
      usage: {
        inputTokens: 1000,
        outputTokens: 120,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0.01,
      },
      error: null,
      children: [],
      ...overrides,
    },
    systemPrompt: null,
    skillRoots: [],
    skillsActivated: [],
    waitIntervals: [],
    toolPayloads: toolPayloads ?? {},
    ttftSamples: [],
  };
}

describe("P1 RuntimeOps Run Diagnosis & Ops Digest", () => {
  test("diagnoseRunHeuristically classifies provider error, tool rejection, timeout, and healthy runs", () => {
    const providerDiag = diagnoseRunHeuristically({
      trace: makeTrace({ status: "failed", error: "401 Unauthorized: invalid api key" }),
      events: [],
    });
    expect(providerDiag.category).toBe("model_or_provider");
    expect(providerDiag.suggestedAction.kind).toBe("check_provider");

    const toolDiag = diagnoseRunHeuristically({
      trace: makeTrace(
        { status: "failed" },
        {
          c1: { input: '{"verb":"fix"}', output: "missing slots: acceptance", isError: true },
        },
      ),
      events: [
        { seq: 1, type: "tool_call", data: { callId: "c1", toolName: "dispatch" }, ts: 2000 },
      ],
    });
    expect(toolDiag.category).toBe("tool_rejection");
    expect(toolDiag.headline).toContain("dispatch");
    expect(toolDiag.suggestedAction.kind).toBe("promote_eval");

    const timeoutDiag = diagnoseRunHeuristically({
      trace: makeTrace({ status: "timeout", activeDurationMs: 95_000 }),
      events: [],
    });
    expect(timeoutDiag.category).toBe("timeout");
    expect(timeoutDiag.suggestedAction.kind).toBe("tune_member");

    const okDiag = diagnoseRunHeuristically({
      trace: makeTrace({ status: "completed" }),
      events: [],
    });
    expect(okDiag.category).toBe("healthy");
    expect(okDiag.suggestedAction.kind).toBe("none");
  });

  test("diagnoseRun enriches with AiJsonAdvisor when useAi=true", async () => {
    const diag = await diagnoseRun({
      trace: makeTrace(
        { status: "failed" },
        { c1: { input: "{}", output: "missing acceptance", isError: true } },
      ),
      events: [],
      useAi: true,
      advisor: {
        askJson: async () => ({
          modelId: "deepseek/deepseek-flash",
          data: {
            headline: "前台未先追问验收标准直接派发导致 dispatch 被拒",
            rootCause: "模型跳过 ask_question 强行派发，缺失 acceptance 槽位。",
            suggestedAction: {
              kind: "promote_eval",
              label: "沉淀为路由回归用例",
              detail: "保存进 front-desk-routing 评测集并收紧 SOUL 追问规则。",
            },
          } as never,
        }),
      },
    });
    expect(diag.source).toBe("ai");
    expect(diag.advisorModel).toBe("deepseek/deepseek-flash");
    expect(diag.headline).toContain("验收标准");
    expect(diag.suggestedAction.kind).toBe("promote_eval");
  });

  test("buildOpsDigest prioritizes spinning runs, failures, and error-prone tools", () => {
    const summary = {
      runs: 10,
      byAgent: [
        {
          agentId: "front",
          runs: 10,
          completed: 8,
          failed: 2,
          costUsd: 0.1,
          tokens: 1000,
          avgDurationMs: 5000,
        },
      ],
      failures: [
        {
          runId: "run-fail-1",
          agentId: "front",
          status: "failed",
          modelId: "m1",
          createdAt: 1000,
          durationMs: 4000,
          inputTokens: 100,
          outputTokens: 20,
          error: "boom",
        },
      ],
      failureCauses: [{ cause: "tool_error", count: 2 }],
      spinningRuns: [
        {
          runId: "run-spin-1",
          status: "timeout",
          modelId: "m1",
          toolCalls: 12,
          durationMs: 90_000,
          outputTokens: 5,
        },
      ],
      toolStats: [
        {
          toolName: "dispatch",
          calls: 5,
          errors: 3,
          errorRate: 0.6,
          avgMs: 200,
          p50Ms: 200,
          p95Ms: 300,
        },
      ],
      qualitySignals: {
        unaskedQuestion: 0,
        irreversibleUnasked: 0,
        statusQuestionDispatched: 0,
        unroutedWork: 0,
        answerCorrected: 0,
        total: 0,
      },
    } as unknown as ReturnType<RuntimeOpsStore["telemetrySummary"]>;

    const digest = buildOpsDigest(summary);
    expect(digest.healthy).toBe(false);
    expect(digest.items).toHaveLength(3);
    expect(digest.items[0]?.id).toBe("spinning");
    expect(digest.items[1]?.id).toBe("failures");
    expect(digest.items[2]?.id).toBe("tool-dispatch");
  });
});
