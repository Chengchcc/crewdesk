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

describe("buildRunInput KV-cache prefix stability", () => {
  test("keeps systemPrompt byte-identical across runs when runId, todo, and recall change", () => {
    const firstRun: AgentRun = { ...makeRun(), runId: "run-1", systemPrompt: "You are helpful." };
    const secondRun: AgentRun = { ...makeRun(), runId: "run-2", systemPrompt: "You are helpful." };
    const firstTodo = JSON.stringify([{ id: "1", text: "Outline ch1", status: "in_progress" }]);
    const secondTodo = JSON.stringify([
      { id: "1", text: "Outline ch1", status: "done" },
      { id: "2", text: "Draft ch1", status: "in_progress" },
    ]);

    const first = buildRunInput(
      firstRun,
      [],
      makeInput("m1", "Start"),
      { root: "/tmp/ws", access: "read_write" },
      "sess-1",
      firstTodo,
      "tok-1",
      undefined,
      "<recall>\n- hit A\n</recall>",
    );
    const second = buildRunInput(
      secondRun,
      [],
      makeInput("m2", "Continue"),
      { root: "/tmp/ws", access: "read_write" },
      "sess-1",
      secondTodo,
      "tok-2",
      undefined,
      "<recall>\n- hit B\n</recall>",
    );

    expect(first.run.systemPrompt).toBe(second.run.systemPrompt);
    expect(first.run.systemPrompt).not.toContain("run-1");
    expect(first.run.systemPrompt).not.toContain("Outline ch1");
    expect(first.run.systemPrompt).not.toContain("hit A");

    expect(first.input.message.text).toContain("<turn_context>");
    expect(first.input.message.text).toContain("- [~] Outline ch1 (id: 1)");
    expect(first.input.message.text).toContain("hit A");
    expect(second.input.message.text).toContain("- [x] Outline ch1 (id: 1)");
    expect(second.input.message.text).toContain("- [~] Draft ch1 (id: 2)");
    expect(second.input.message.text).toContain("hit B");
  });
});
