import { describe, expect, test } from "bun:test";
import type { AgentRun, BranchInput } from "./domain.js";
import { buildRunInput } from "./execution-input.js";
import type { ProjectedHistoryItem } from "./protocol/index.js";

function makeRun(): AgentRun {
  return {
    runId: "run-1",
    branchId: "br-1",
    conversationId: "conv-1",
    agentId: "pa-1",
    modelRef: { backendKind: "acp", modelId: "acp/oma" },
    status: "running",
    idempotencyKey: "ik-1",
    terminalResult: null,
    configRevision: 1,
    workspace: null,
    productTools: null,
    systemPrompt: null,
    skillRoots: null,
    permissionMode: null,
    toolPolicy: null,
    todoSnapshot: null,
    nativeSessionRef: null,
    authorization: "user",
    risk: null,
    parentRunId: null,
    requirementId: null,
    createdAt: Date.now(),
    terminalAt: null,
    resultNotifiedAt: null,
  };
}

function makeInput(id: string, text: string): BranchInput {
  return {
    inputId: "in-1",
    seq: 1,
    branchId: "br-1",
    mode: "normal",
    message: { id, role: "user", text },
    status: "delivering",
    deliveryIdempotencyKey: "dik-1",
    inputIdempotencyKey: "ik-1",
    runId: "run-1",
    configSnapshot: {
      modelRef: { backendKind: "acp", modelId: "acp/oma" },
      configRevision: 1,
      workspace: null,
      systemPrompt: null,
      skillRoots: null,
      permissionMode: null,
    },
    createdAt: Date.now(),
    deliveredAt: null,
  };
}

describe("buildRunInput history bridge", () => {
  test("drops the trailing duplicate current prompt when bridging a forked session/new", () => {
    const history: ProjectedHistoryItem[] = [
      { productEntryId: "e1", message: { id: "m1", role: "user", text: "Start task" } },
      { productEntryId: "e2", message: { id: "m2", role: "assistant", text: "Step 1 done" } },
      { productEntryId: "e3", message: { id: "m3", role: "user", text: "Corrected step 2" } },
    ];
    const built = buildRunInput(
      makeRun(),
      history,
      makeInput("m3", "Corrected step 2"),
      { root: "/tmp/ws", access: "read_write" },
      undefined,
      null,
      "tok-1",
    );
    expect(built.input.message.text).toBe(
      "User: Start task\n\nAssistant: Step 1 done\n\nCorrected step 2",
    );
  });

  test("omits bridge entirely when history only contains the current user message", () => {
    const history: ProjectedHistoryItem[] = [
      { productEntryId: "e1", message: { id: "m1", role: "user", text: "Hello" } },
    ];
    const built = buildRunInput(
      makeRun(),
      history,
      makeInput("m1", "Hello"),
      { root: "/tmp/ws", access: "read_write" },
      undefined,
      null,
      "tok-1",
    );
    expect(built.input.message.text).toBe("Hello");
  });
});
