import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { api, setupTestApp, type TestApp } from "../../testing/app-harness.js";

let harness: TestApp;

beforeAll(async () => {
  harness = await setupTestApp();
});

afterAll(() => harness.dispose());

describe("proposal routes", () => {
  test("a target with nothing proposed answers with null", async () => {
    const res = await api(harness, "GET", "/api/proposals/agent_config/agent-nobody");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ proposal: null });
  });

  test("an unknown kind is refused rather than guessed at", async () => {
    const res = await api(harness, "GET", "/api/proposals/something_else/agent-1");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("unknown proposal kind");
  });

  test("only adopted or discarded are decisions; anything else is a bad request", async () => {
    const res = await api(harness, "POST", "/api/proposal-decisions/p-nope", {
      decision: "maybe",
    });
    expect(res.status).toBe(400);
  });

  test("deciding a proposal that is not pending is a conflict", async () => {
    const res = await api(harness, "POST", "/api/proposal-decisions/p-nope", {
      decision: "adopted",
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toContain("no longer pending");
  });

  test("conversation proposals can be listed, adopted in 1 click (creating a member + SOUL.md), and discarded", async () => {
    // Create a conversation so the ledger feedback hook has a real room to write into.
    const convRes = await api(harness, "POST", "/api/conversations", { title: "Novel Project" });
    expect(convRes.status).toBe(201);
    const { conversationId } = (await convRes.json()) as { conversationId: string };

    const p1 = harness.proposalSvc.propose(
      "agent_config",
      "new",
      {
        name: "Novel Architect",
        harness: "oma",
        role: "worker",
        description: "Designs multi-volume sci-fi outlines",
        soul: "# Novel Architect\nWrite coherent arcs.",
      },
      { conversationId },
    );
    const p2 = harness.proposalSvc.propose(
      "agent_config",
      "new",
      { name: "Discard Me", harness: "oma" },
      { conversationId },
    );

    const listBefore = await api(harness, "GET", `/api/conversations/${conversationId}/proposals`);
    expect(listBefore.status).toBe(200);
    const beforeBody = (await listBefore.json()) as {
      proposals: Array<{ id: string; status: string; conversationId: string | null }>;
    };
    expect(beforeBody.proposals.map((p) => p.id)).toEqual([p2.id, p1.id]);
    expect(beforeBody.proposals.every((p) => p.status === "pending")).toBe(true);

    // 1-click adopt p1 creates the member and writes SOUL.md
    const adoptRes = await api(harness, "POST", `/api/proposal-decisions/${p1.id}`, {
      decision: "adopted",
    });
    expect(adoptRes.status).toBe(200);
    const adoptBody = (await adoptRes.json()) as {
      ok: boolean;
      result: { action: string; resourceKind: string; resourceId: string; label: string } | null;
      summary: string;
    };
    expect(adoptBody.ok).toBe(true);
    expect(adoptBody.result?.action).toBe("created");
    expect(adoptBody.result?.resourceKind).toBe("agent");
    expect(adoptBody.result?.label).toBe("Novel Architect");
    const createdId = adoptBody.result?.resourceId ?? "";
    expect(createdId).not.toBe("");

    // Verify the created member exists and received SOUL.md
    const agentRes = await api(harness, "GET", `/api/agents/${createdId}`);
    expect(agentRes.status).toBe(200);
    const idRes = await api(harness, "GET", `/api/agents/${createdId}/identity`);
    expect(idRes.status).toBe(200);
    const idBody = (await idRes.json()) as { soul: string | null };
    expect(idBody.soul).toContain("Novel Architect");

    // Discard p2
    const discardRes = await api(harness, "POST", `/api/proposal-decisions/${p2.id}`, {
      decision: "discarded",
    });
    expect(discardRes.status).toBe(200);

    // Conversation proposals reflect both statuses and summaries
    const listAfter = await api(harness, "GET", `/api/conversations/${conversationId}/proposals`);
    const afterBody = (await listAfter.json()) as {
      proposals: Array<{ id: string; status: string; resolutionSummary: string | null }>;
    };
    expect(afterBody.proposals.map((p) => [p.id, p.status])).toEqual([
      [p2.id, "discarded"],
      [p1.id, "adopted"],
    ]);
    expect(afterBody.proposals.find((p) => p.id === p1.id)?.resolutionSummary).toContain(createdId);

    // Ledger received both non-triggering feedback messages
    const msgRes = await api(harness, "GET", `/api/conversations/${conversationId}/export`);
    expect(msgRes.status).toBe(200);
    const serialized = await msgRes.text();
    expect(serialized).toContain("已采纳提案");
    expect(serialized).toContain(createdId);
    expect(serialized).toContain("已忽略提案");
  });
});
