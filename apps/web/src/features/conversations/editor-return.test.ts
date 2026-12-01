import { describe, expect, test } from "bun:test";
import type { PendingProposalRow } from "@/lib/api";
import { resolveEditorReturn } from "./editor-return";

const wfProposal: PendingProposalRow = {
  id: "prop-wf",
  kind: "workflow_definition",
  targetId: "artifact-gc",
  conversationId: null,
  payload: { meta: { name: "Weekly artifact GC" } },
  createdAt: 200,
};

const memberProposal: PendingProposalRow = {
  id: "prop-member",
  kind: "agent_config",
  targetId: "new",
  conversationId: null,
  payload: { name: "UX Designer" },
  createdAt: 150,
};

describe("resolveEditorReturn", () => {
  test("editor:workflow jumps straight to the pending workflow draft editor when present", () => {
    const res = resolveEditorReturn({
      origin: "editor:workflow",
      pendingProposals: [memberProposal, wfProposal],
    });
    expect(res.primary).toEqual({
      href: "/workflows/artifact-gc?edit=1",
      label: "Weekly artifact GC",
      isDraft: true,
    });
    expect(res.proposals.map((p) => p.id)).toEqual(["prop-wf"]);
  });

  test("editor:workflow falls back to /workflows when no pending draft exists", () => {
    const res = resolveEditorReturn({
      origin: "editor:workflow",
      pendingProposals: [memberProposal],
    });
    expect(res.primary).toEqual({
      href: "/workflows",
      label: "Back to Workflows",
      isDraft: false,
    });
    expect(res.proposals).toEqual([]);
  });

  test("editor:member jumps to /team/<targetId>/edit (including /team/new/edit)", () => {
    const res = resolveEditorReturn({
      origin: "editor:member",
      pendingProposals: [memberProposal, wfProposal],
    });
    expect(res.primary).toEqual({
      href: "/team/new/edit",
      label: "UX Designer",
      isDraft: true,
    });
    expect(res.proposals.map((p) => p.id)).toEqual(["prop-member"]);
  });

  test("regular chat keeps primary null while exposing pending proposals in context panel", () => {
    const res = resolveEditorReturn({
      origin: "user",
      pendingProposals: [wfProposal, memberProposal],
    });
    expect(res.primary).toBeNull();
    expect(res.proposals.map((p) => p.id)).toEqual(["prop-wf", "prop-member"]);
  });
});
