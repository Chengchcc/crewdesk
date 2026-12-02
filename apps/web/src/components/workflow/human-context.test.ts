import { describe, expect, test } from "bun:test";
import { extractHumanGateContext } from "./human-context";

describe("extractHumanGateContext", () => {
  const def = {
    edges: [
      { from: "start", to: "draft_chapter" },
      { from: "draft_chapter", to: "continuity_audit" },
      { from: "continuity_audit", to: "draft_chapter", kind: "rework" },
      { from: "continuity_audit", to: "author_review" },
    ],
  };

  test("prioritizes direct upstream node, counts rework rounds, and omits superseded drafts", () => {
    const ctx = extractHumanGateContext(
      def,
      [
        { nodeId: "start", status: "completed", output: { chapter: "vol3-ch10" } },
        {
          nodeId: "draft_chapter",
          status: "superseded",
          output: { draftPath: "drafts/vol3-ch10.md", summary: "v1 draft with W1-W8" },
        },
        {
          nodeId: "continuity_audit",
          status: "superseded",
          output: { verdict: "REVISE", reason: "Found W1-W8" },
        },
        {
          nodeId: "draft_chapter",
          status: "completed",
          output: {
            draftPath: "drafts/vol3-ch10.md",
            wordCount: 3689,
            summary: "Fixed W1-W8 cleanly",
          },
        },
        {
          nodeId: "continuity_audit",
          status: "completed",
          output: {
            verdict: "PASS",
            reason: "All rework items resolved cleanly.",
            revisionNotes: "Optional polish: trim line 15.",
            reportPath: "reports/vol3-ch10-audit.md",
          },
        },
        { nodeId: "author_review", status: "waiting_human", output: null },
      ],
      "author_review",
    );

    expect(ctx.reworkRounds).toBe(1);
    expect(ctx.items.map((i) => i.nodeId)).toEqual(["continuity_audit", "draft_chapter"]);
    const audit = ctx.items[0]!;
    expect(audit.isDirectUpstream).toBe(true);
    expect(audit.reworked).toBe(1);
    expect(audit.verdict).toBe("PASS");
    expect(audit.summary).toBe("All rework items resolved cleanly.");
    expect(audit.notes).toBe("Optional polish: trim line 15.");
    expect(audit.files).toEqual([{ label: "reportPath", path: "reports/vol3-ch10-audit.md" }]);

    const draft = ctx.items[1]!;
    expect(draft.isDirectUpstream).toBe(false);
    expect(draft.files).toEqual([{ label: "draftPath", path: "drafts/vol3-ch10.md" }]);
    expect(draft.metrics).toEqual([{ label: "wordCount", value: "3689" }]);
    expect(draft.summary).toBe("Fixed W1-W8 cleanly");
  });

  test("returns empty context when no completed upstream nodes carry output", () => {
    const ctx = extractHumanGateContext(
      def,
      [{ nodeId: "start", status: "completed", output: {} }],
      "author_review",
    );
    expect(ctx).toEqual({ reworkRounds: 0, items: [] });
  });
});
