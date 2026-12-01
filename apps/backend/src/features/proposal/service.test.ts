import { describe, expect, test } from "bun:test";
import { openDb } from "../../infra/sqlite/db.js";
import { sqliteProposalAdapter } from "./adapter-sqlite.js";
import type { ProposalRow } from "./domain.js";
import type { ProposalPort } from "./ports.js";
import { createProposalService } from "./service.js";

function memoryPort(): ProposalPort & { rows: ProposalRow[] } {
  const rows: ProposalRow[] = [];
  return {
    rows,
    insert(row) {
      rows.push({
        ...row,
        conversationId: row.conversationId ?? null,
        status: "pending",
        resolvedAt: null,
        resolutionSummary: null,
      });
    },
    listPending(kind) {
      return [...rows]
        .reverse()
        .filter((r) => r.status === "pending" && (kind === undefined || r.kind === kind));
    },
    listForConversation(conversationId, limit = 50) {
      return [...rows]
        .reverse()
        .filter((r) => r.conversationId === conversationId)
        .slice(0, limit);
    },
    latestPending(kind, targetId) {
      return (
        [...rows]
          .reverse()
          .find((r) => r.kind === kind && r.targetId === targetId && r.status === "pending") ?? null
      );
    },
    resolve(id, status, resolvedAt, payload, resolutionSummary) {
      const row = rows.find((r) => r.id === id && r.status === "pending");
      if (!row) return false;
      row.status = status;
      row.resolvedAt = resolvedAt;
      if (payload !== undefined) row.payload = payload;
      if (resolutionSummary !== undefined) row.resolutionSummary = resolutionSummary;
      return true;
    },
  };
}

function serviceOf(port: ProposalPort) {
  let n = 0;
  return createProposalService({ port, idGen: () => `p${++n}`, now: () => 1000 + n });
}

describe("proposals", () => {
  test("a proposal is readable while it is pending", () => {
    const service = serviceOf(memoryPort());
    const made = service.propose("agent_config", "agent-1", { name: "x" });
    expect(service.pending("agent_config", "agent-1")).toEqual(made);
    // Another target (or another kind) does not see it.
    expect(service.pending("agent_config", "agent-2")).toBeNull();
    expect(service.pending("workflow_definition", "agent-1")).toBeNull();
  });

  test("the newest pending proposal is the one a page adopts", () => {
    const service = serviceOf(memoryPort());
    service.propose("workflow_definition", "wf-1", { first: true });
    const second = service.propose("workflow_definition", "wf-1", { second: true });
    expect(service.pending("workflow_definition", "wf-1")).toEqual(second);
  });

  test("resolving moves a proposal out of pending exactly once", () => {
    const service = serviceOf(memoryPort());
    const made = service.propose("agent_config", "agent-1", { name: "x" });
    expect(service.resolve(made.id, "adopted")).toBe(true);
    expect(service.pending("agent_config", "agent-1")).toBeNull();
    // A second click — or a second page — is not a second decision.
    expect(service.resolve(made.id, "discarded")).toBe(false);
  });

  test("the values an adoption applied replace what the tool sent", () => {
    const port = memoryPort();
    const service = serviceOf(port);
    const made = service.propose("project_update", "p1", { name: "tool" });
    expect(service.resolve(made.id, "adopted", { name: "human" })).toBe(true);
    expect(port.rows[0]?.payload).toBe(JSON.stringify({ name: "human" }));
  });

  test("a row whose kind nobody recognises is dropped, not guessed at", () => {
    const port = memoryPort();
    port.rows.push({
      id: "p9",
      kind: "something_else",
      targetId: "agent-1",
      conversationId: null,
      payload: "{}",
      status: "pending",
      createdAt: 1,
      resolvedAt: null,
      resolutionSummary: null,
    });
    expect(serviceOf(port).pending("agent_config", "agent-1")).toBeNull();
  });

  test("a payload that is not JSON is dropped rather than handed on half-shaped", () => {
    const port = memoryPort();
    port.rows.push({
      id: "p8",
      kind: "agent_config",
      targetId: "agent-1",
      conversationId: null,
      payload: "{not json",
      status: "pending",
      createdAt: 1,
      resolvedAt: null,
      resolutionSummary: null,
    });
    expect(serviceOf(port).pending("agent_config", "agent-1")).toBeNull();
  });

  test("sqlite adapter supersedes older pending proposals for the same (kind, targetId) on adoption", () => {
    const db = openDb(":memory:");
    try {
      const port = sqliteProposalAdapter(db);
      let n = 0;
      const service = createProposalService({ port, idGen: () => `sp${++n}`, now: () => 2000 + n });
      const older = service.propose("agent_config", "researcher", { model: "old" });
      const newer = service.propose("agent_config", "researcher", { model: "new" });
      const otherTarget = service.propose("agent_config", "coder", { model: "stay" });

      expect(service.resolve(newer.id, "adopted")).toBe(true);
      expect(service.pending("agent_config", "researcher")).toBeNull();
      expect(service.pendingAll("agent_config").map((p) => p.id)).toEqual([otherTarget.id]);
      expect(service.resolve(older.id, "adopted")).toBe(false);
    } finally {
      db.close();
    }
  });

  test("sqlite adapter links proposals to conversationId and keeps distinct new-member drafts pending", () => {
    const db = openDb(":memory:");
    try {
      const port = sqliteProposalAdapter(db);
      let n = 0;
      const service = createProposalService({ port, idGen: () => `cp${++n}`, now: () => 3000 + n });
      const dupArchitect = service.propose(
        "agent_config",
        "new",
        { name: "Story Architect", harness: "oma" },
        { conversationId: "conv-1" },
      );
      const architect = service.propose(
        "agent_config",
        "new",
        { name: "Story Architect", harness: "oma", description: "v2" },
        { conversationId: "conv-1" },
      );
      const writer = service.propose(
        "agent_config",
        "new",
        { name: "Chapter Writer", harness: "oma" },
        { conversationId: "conv-1" },
      );
      service.propose(
        "project_creation",
        "other-proj",
        { name: "other-proj", repoUrl: "https://example.com/r.git" },
        { conversationId: "conv-2" },
      );

      expect(
        service.resolve(architect.id, "adopted", undefined, 'Created member "Story Architect"'),
      ).toBe(true);

      // Same-name duplicate draft is superseded, while the distinct second member stays pending.
      expect(service.pendingById(dupArchitect.id)).toBeNull();
      expect(service.pendingById(writer.id)?.id).toBe(writer.id);

      const history = service.listForConversation("conv-1", 10);
      expect(history.map((h) => [h.id, h.status, h.resolutionSummary])).toEqual([
        [writer.id, "pending", null],
        [architect.id, "adopted", 'Created member "Story Architect"'],
        [dupArchitect.id, "discarded", "Superseded by adopted proposal with the same name"],
      ]);
    } finally {
      db.close();
    }
  });
});
