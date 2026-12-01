import { describe, expect, test } from "bun:test";
import type { AgentRun } from "./domain.js";
import {
  createNotifyDispatcher,
  MAX_WAKE_DEPTH,
  type NotifyDispatcherDeps,
} from "./notify-dispatcher.js";

function run(overrides: Partial<AgentRun> & { runId: string }): AgentRun {
  return {
    branchId: "br-1",
    conversationId: "conv-1",
    agentId: "front",
    modelRef: { backendKind: "oma", modelId: "fake/echo" },
    status: "completed",
    configRevision: 1,
    createdAt: 0,
    authorization: null,
    parentRunId: null,
    ...overrides,
  } as AgentRun;
}

interface Harness {
  deps: NotifyDispatcherDeps;
  steered: Array<{ branchId: string; inputId: string; text: string }>;
  posted: Array<{ trigger: boolean; authorization: string; content: string }>;
  /** ADR 0060 D6: runIds the notice was confirmed delivered for. */
  notified: string[];
  enqueued: number;
}

function harness(options: {
  runs: Map<string, AgentRun>;
  activeParent: boolean;
  injectFails?: boolean;
  /** The conversation's front desk; `null` = none bound. */
  frontDesk?: string | null;
}): Harness {
  const steered: Harness["steered"] = [];
  const posted: Harness["posted"] = [];
  const notified: string[] = [];
  const state = { enqueued: 0 };
  const deps: NotifyDispatcherDeps = {
    getRun: async (id) => options.runs.get(id) ?? null,
    getFrontDeskAgent: async () => (options.frontDesk === undefined ? "front" : options.frontDesk),
    getActiveRun: async (branchId) =>
      options.activeParent && branchId === "br-1" ? { runId: "run-parent" } : null,
    enqueueSteer: async (_input) => {
      state.enqueued += 1;
      return { inputId: `in-${state.enqueued}`, queued: true, acquired: false };
    },
    injectSteer: async (branchId, input) => {
      if (options.injectFails) throw new Error("no live loop");
      steered.push({ branchId, inputId: input.inputId, text: input.message.text ?? "" });
    },
    postMessage: async (input) => {
      posted.push({
        trigger: input.trigger,
        authorization: input.authorization,
        content: input.content,
      });
    },
    markNotified: async (runId) => {
      notified.push(runId);
    },
  };
  return {
    deps,
    steered,
    posted,
    notified,
    get enqueued() {
      return state.enqueued;
    },
  } as Harness & { enqueued: number };
}

describe("ADR 0059 notifyDispatcher", () => {
  test("a live dispatcher is steered — no new run, the notice lands mid-turn", async () => {
    const runs = new Map([
      ["worker-run", run({ runId: "worker-run", agentId: "worker", parentRunId: "front-run" })],
      ["front-run", run({ runId: "front-run", status: "running" })],
    ]);
    const h = harness({ runs, activeParent: true });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "worker",
      conversationId: "conv-1",
      runId: "worker-run",
      text: "done",
      wake: true,
    });
    expect(result.delivered).toBe("steer");
    expect(h.steered).toHaveLength(1);
    expect(h.posted).toHaveLength(0);
    // Confirmed delivery is what keeps recovery from sending it twice.
    expect(h.notified).toEqual(["worker-run"]);
  });

  test("an idle dispatcher gets a queued input authorized result:<worker>", async () => {
    const runs = new Map([
      ["worker-run", run({ runId: "worker-run", agentId: "worker", parentRunId: "front-run" })],
      ["front-run", run({ runId: "front-run" })],
    ]);
    const h = harness({ runs, activeParent: false });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "worker",
      conversationId: "conv-1",
      runId: "worker-run",
      text: "done",
      wake: true,
    });
    expect(result.delivered).toBe("queued");
    expect(h.posted[0]?.trigger).toBe(true);
    expect(h.posted[0]?.authorization).toBe("result:worker");
    expect(h.notified).toEqual(["worker-run"]);
  });

  test("progress lands unaddressed — a worker must never interrupt its dispatcher", async () => {
    const runs = new Map([
      ["worker-run", run({ runId: "worker-run", agentId: "worker", parentRunId: "front-run" })],
      ["front-run", run({ runId: "front-run", status: "running" })],
    ]);
    const h = harness({ runs, activeParent: true });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "worker",
      conversationId: "conv-1",
      runId: "worker-run",
      text: "half way",
      wake: false,
    });
    expect(result.delivered).toBe("ledger");
    // Even with a live dispatcher: progress takes the ledger rail only.
    expect(h.steered).toHaveLength(0);
    expect(h.posted[0]?.trigger).toBe(false);
    // A ledger note is NOT a delivery: recovery must still be able to send the
    // real terminal notice.
    expect(h.notified).toEqual([]);
  });

  function buildAlternatingChain(workerSteps: number): {
    runs: Map<string, AgentRun>;
    leafRunId: string;
  } {
    // Models the real PA multi-step topology:
    // front(0) -> w1(1) -> front(2) -> w2(3) -> ... -> wN(2N-1)
    const runs = new Map<string, AgentRun>();
    let prevId = "front-0";
    runs.set(prevId, run({ runId: prevId, agentId: "front", parentRunId: null }));
    for (let step = 1; step <= workerSteps; step += 1) {
      const wId = `worker-${step}`;
      runs.set(wId, run({ runId: wId, agentId: `w${step}`, parentRunId: prevId }));
      if (step < workerSteps) {
        const fId = `front-${step}`;
        runs.set(fId, run({ runId: fId, agentId: "front", parentRunId: wId }));
        prevId = fId;
      } else {
        prevId = wId;
      }
    }
    return { runs, leafRunId: prevId };
  }

  test("multi-step PA -> worker -> PA chains (e.g. 6 sequential worker steps) wake normally", async () => {
    const { runs, leafRunId } = buildAlternatingChain(6);
    const h = harness({ runs, activeParent: false });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "w6",
      conversationId: "conv-1",
      runId: leafRunId,
      text: "step 6 done",
      wake: true,
    });
    expect(result.delivered).toBe("queued");
    expect(h.posted[0]?.trigger).toBe(true);
    expect(h.posted[0]?.authorization).toBe("result:w6");
    expect(h.posted[0]?.content).toBe("step 6 done");
  });

  test("at the safety fuse ceiling, front desk is still woken with result:cap:* even when parent IS front desk", async () => {
    // 21 sequential worker steps => parent front-20 has depth = 40 >= MAX_WAKE_DEPTH (40).
    const { runs, leafRunId } = buildAlternatingChain(MAX_WAKE_DEPTH / 2 + 1);
    const h = harness({ runs, activeParent: true });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "w-last",
      conversationId: "conv-1",
      runId: leafRunId,
      text: "done",
      wake: true,
    });
    expect(result.delivered).toBe("queued");
    expect(MAX_WAKE_DEPTH).toBe(40);
    expect(h.steered).toHaveLength(0);
    expect(h.posted[0]?.trigger).toBe(true);
    expect(h.posted[0]?.authorization).toBe("result:cap:w-last");
    expect(h.posted[0]?.content).toContain("自动协作链已达安全上限");
  });

  test("at the depth limit with no front desk bound, the fact still lands addressee-free", async () => {
    const { runs, leafRunId } = buildAlternatingChain(MAX_WAKE_DEPTH / 2 + 1);
    const h = harness({ runs, activeParent: true, frontDesk: null });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "w-last",
      conversationId: "conv-1",
      runId: leafRunId,
      text: "done",
      wake: true,
    });
    expect(result.delivered).toBe("ledger");
    expect(h.posted[0]?.trigger).toBe(false);
    expect(h.posted[0]?.content).toContain("自动协作链已达安全上限");
  });

  test("a failed steer falls back to the queued rail (the run settled in between)", async () => {
    const runs = new Map([
      ["worker-run", run({ runId: "worker-run", agentId: "worker", parentRunId: "front-run" })],
      ["front-run", run({ runId: "front-run" })],
    ]);
    const h = harness({ runs, activeParent: true, injectFails: true });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "worker",
      conversationId: "conv-1",
      runId: "worker-run",
      text: "done",
      wake: true,
    });
    expect(result.delivered).toBe("queued");
    expect(h.posted[0]?.trigger).toBe(true);
  });

  test("a run with no parent is a no-op (nothing to travel back to)", async () => {
    const runs = new Map([["solo-run", run({ runId: "solo-run", agentId: "human-run" })]]);
    const h = harness({ runs, activeParent: true });
    const result = await createNotifyDispatcher(h.deps)({
      fromAgentId: "human-run",
      conversationId: "conv-1",
      runId: "solo-run",
      text: "done",
      wake: true,
    });
    expect(result.delivered).toBe("ledger");
    expect(h.posted).toHaveLength(0);
    expect(h.steered).toHaveLength(0);
  });
});
