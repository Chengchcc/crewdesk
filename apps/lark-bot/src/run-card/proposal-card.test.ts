import { describe, expect, test } from "bun:test";
import {
  canAdoptInLarkCard,
  type LarkProposalItem,
  proposalWebUrl,
  renderProposalCard,
} from "./proposal-card.js";

const baseProposal: LarkProposalItem = {
  id: "prop-1",
  kind: "agent_config",
  targetId: "new",
  conversationId: "conv-1",
  payload: {
    name: "故事架构师",
    harness: "oma",
    role: "worker",
    model: "anthropic/claude-sonnet-4-6",
    description: "负责 AI 小说的大纲与卷章规划",
    soul: "# 故事架构师\n专注硬科幻叙事结构。",
  },
  status: "pending",
  resolutionSummary: null,
};

describe("proposal-card", () => {
  test("agent and project proposals allow 1-click Lark approval; workflow definitions redirect to Web", () => {
    expect(canAdoptInLarkCard({ kind: "agent_config" })).toBe(true);
    expect(canAdoptInLarkCard({ kind: "project_creation" })).toBe(true);
    expect(canAdoptInLarkCard({ kind: "project_update" })).toBe(true);
    expect(canAdoptInLarkCard({ kind: "workflow_definition" })).toBe(false);
  });

  test("pending agent_config card offers 1-click Approve & Apply, Discard, and Web link", () => {
    const card = renderProposalCard(baseProposal, { webUrl: "http://localhost:3001" });
    const raw = JSON.stringify(card);
    expect(raw).toContain("待确认提案 · 新成员");
    expect(raw).toContain("故事架构师");
    expect(raw).toContain("SOUL.md 预览");
    expect(raw).toContain("proposal_decision");
    expect(raw).toContain("同意并应用");
    expect(raw).toContain("在 Web 中细调");
    expect(raw).toContain("http://localhost:3001/chat/conv-1");
  });

  test("pending workflow_definition card omits 1-click approve and directs user to Web", () => {
    const wfProposal: LarkProposalItem = {
      id: "prop-wf",
      kind: "workflow_definition",
      targetId: "nightly-audit",
      conversationId: "conv-1",
      payload: {
        definition: {
          meta: { name: "Nightly Audit" },
          nodes: [{ id: "start" }, { id: "s1", type: "script" }],
          edges: [{ from: "start", to: "s1" }],
        },
        requiresApprovalFor: ["script", "cron"],
      },
      status: "pending",
      resolutionSummary: null,
    };
    const card = renderProposalCard(wfProposal, { webUrl: "http://localhost:3001" });
    const raw = JSON.stringify(card);
    expect(raw).toContain("前往 Web 预览与审批");
    expect(raw).not.toContain("同意并应用");
    expect(raw).toContain("script、cron");
    expect(raw).toContain("丢弃");
  });

  test("resolved card turns green/grey and removes decision buttons", () => {
    const adopted = renderProposalCard(
      {
        ...baseProposal,
        status: "adopted",
        resolutionSummary: 'Created member "故事架构师" (id: a1)',
      },
      { webUrl: "http://localhost:3001" },
    );
    const raw = JSON.stringify(adopted);
    expect(raw).toContain("已采纳提案");
    expect(raw).toContain('"template":"green"');
    expect(raw).toContain('Created member \\"故事架构师\\" (id: a1)');
    expect(raw).not.toContain("proposal_decision");
  });

  test("proposalWebUrl falls back to resource editor when conversationId is null", () => {
    expect(
      proposalWebUrl("http://box:3001/", {
        kind: "workflow_definition",
        targetId: "wf-1",
        conversationId: null,
      }),
    ).toBe("http://box:3001/workflows/wf-1?edit=1");
    expect(
      proposalWebUrl(null, { kind: "agent_config", targetId: "new", conversationId: "c1" }),
    ).toBeNull();
  });

  test("workflow_definition card without webUrl avoids pointing to a missing button and prints the Web path", () => {
    const card = renderProposalCard(
      {
        id: "prop-wf-nohost",
        kind: "workflow_definition",
        targetId: "artifact-gc",
        conversationId: null,
        payload: { meta: { name: "Weekly artifact GC" }, nodes: [], edges: [] },
        status: "pending",
        resolutionSummary: null,
      },
      { webUrl: null },
    );
    const raw = JSON.stringify(card);
    expect(raw).not.toContain("请点击下方按钮");
    expect(raw).not.toContain("proposal_open_web");
    expect(raw).toContain("/workflows/artifact-gc?edit=1");
  });
});
