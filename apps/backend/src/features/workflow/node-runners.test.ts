import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canSandbox } from "@chengchenccc/sandbox";
import { createNodeRunners } from "./node-runners.js";

const store = { get: () => undefined, set: async () => {}, delete: async () => {} };

describe("createNodeRunners", () => {
  test("script nodes are opt-in: disabled runner rejects unapproved workflows (H2)", async () => {
    const runners = createNodeRunners({
      dataDir: ".backend-data/workflow-scripts",
      scriptsEnabled: false,
      isApprovedScript: (wfId) => wfId === "approved-wf",
    });
    await expect(
      runners.script.run(
        { id: "s", type: "script", code: "export default async () => ({})" },
        { input: {}, store, context: { executionId: "e", nodeId: "s", workflowId: "wf" } },
      ),
    ).rejects.toThrow(/WORKFLOW_SCRIPTS_ENABLED/);
  });

  test.skipIf(!canSandbox())(
    "human-approved workflow script executes even when scriptsEnabled=false and writes to worktreePath cleanly",
    async () => {
      const worktree = mkdtempSync(join(tmpdir(), "wf-script-wt-"));
      try {
        const runners = createNodeRunners({
          dataDir: ".backend-data/workflow-scripts",
          scriptsEnabled: false,
          isApprovedScript: (wfId) => wfId === "approved-wf",
          denyReadDirs: [".backend-data"],
        });
        const out = await runners.script.run(
          {
            id: "sync",
            type: "script",
            repo: "novel",
            code: `
              import { writeFileSync } from "node:fs";
              export default async (ctx) => {
                writeFileSync("chapter.md", String(ctx.text));
                return { wrote: true };
              };
            `,
          },
          {
            input: { text: "hello worktree" },
            store,
            context: {
              executionId: "e-wt",
              nodeId: "sync",
              workflowId: "approved-wf",
              worktreePath: worktree,
            },
          },
        );
        expect(out.output).toEqual({ wrote: true });
        expect(readFileSync(join(worktree, "chapter.md"), "utf8")).toBe("hello worktree");
        expect(readdirSync(worktree)).toEqual(["chapter.md"]);
      } finally {
        rmSync(worktree, { recursive: true, force: true });
      }
    },
    30_000,
  );

  // Both executing tests need a sandbox that can actually run; a runner whose
  // container refuses the namespaces skips rather than fails (see canSandbox).
  test.skipIf(!canSandbox())(
    "script node executes TS default export under sandbox isolation",
    async () => {
      const runners = createNodeRunners({
        dataDir: ".backend-data/workflow-scripts",
        scriptsEnabled: true,
        denyReadDirs: [".backend-data"],
      });
      const out = await runners.script.run(
        { id: "s", type: "script", code: "export default async (ctx) => ({ sent: ctx.x })" },
        { input: { x: 1 }, store, context: { executionId: "e", nodeId: "s", workflowId: "wf" } },
      );
      expect(out.output).toEqual({ sent: 1 });
    },
    30_000,
  );

  test.skipIf(!canSandbox())(
    "script node times out",
    async () => {
      const runners = createNodeRunners({
        dataDir: ".backend-data/workflow-scripts",
        scriptsEnabled: true,
      });
      await expect(
        runners.script.run(
          {
            id: "s",
            type: "script",
            code: "export default async () => new Promise(() => {})",
            timeoutMs: 50,
          },
          { input: {}, store, context: { executionId: "e", nodeId: "s", workflowId: "wf" } },
        ),
      ).rejects.toThrow(/timed out/);
    },
    30_000,
  );
});
