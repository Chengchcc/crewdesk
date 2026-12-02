import { runInSandbox } from "@chengchenccc/sandbox";
import type { NodeContext, NodeRunResult, StoreApi, WorkflowNode } from "@chengchenccc/workflow";

export interface NodeRunnerDeps {
  dataDir: string;
  /** H2: script nodes execute unattended code — enabled either globally via
   *  WORKFLOW_SCRIPTS_ENABLED or per-workflow via human/proposal Git approval
   *  (ADR 0084 D2). */
  scriptsEnabled: boolean;
  /** Optional per-workflow trust check: true when the workflow definition's
   *  latest committed revision in `<dataDir>/workflows` was authored/adopted by
   *  a human or operator (never an unapproved agent write). */
  isApprovedScript?: (workflowId: string) => boolean;
  /** Directories the script sandbox must not read (H2 isolation). */
  denyReadDirs?: readonly string[];
  /** Emit structured script logs into the execution event stream. */
  onLog?: (executionId: string, data: Record<string, unknown>) => void;
}

export function createNodeRunners(deps: NodeRunnerDeps) {
  return {
    script: {
      async run(
        node: WorkflowNode,
        ctx: { input: Record<string, unknown>; store: StoreApi; context: NodeContext },
      ): Promise<NodeRunResult> {
        if (node.type !== "script") throw new Error(`not a script node: ${node.type}`);
        const allowed =
          deps.scriptsEnabled || Boolean(deps.isApprovedScript?.(ctx.context.workflowId));
        if (!allowed) {
          throw new Error(
            "workflow script nodes are disabled: set WORKFLOW_SCRIPTS_ENABLED=1 or adopt the workflow definition via human approval",
          );
        }
        const log = (event: string, data?: Record<string, unknown>) =>
          deps.onLog?.(ctx.context.executionId, { event, data });
        // Scripts run inside the process sandbox package (spawned bun
        // subprocess, minimal env, hard timeout). Host objects (store, event bus)
        // stay out of the sandbox. H2: runs under bwrap/sandbox-exec with
        // noNetwork: true and denyReadDirs. When `worktreePath` is provided by a
        // repo-aware script node, the worktree is bind-mounted writable as cwd
        // while sibling dataDir secrets remain hidden.
        const result = await runInSandbox({
          code: node.code,
          input: ctx.input,
          timeoutMs: node.timeoutMs ?? 60_000,
          ...(ctx.context.worktreePath ? { cwd: ctx.context.worktreePath, keepCwd: true } : {}),
          isolation: { noNetwork: true, denyReadDirs: deps.denyReadDirs },
        });
        if (result.exitCode !== 0) {
          const detail = result.stderr.trim().split("\n").slice(-3).join(" | ");
          throw new Error(`script failed (exit ${result.exitCode}): ${detail || "unknown error"}`);
        }
        if (result.stdout.trim().length > 0) log("script_stdout", { text: result.stdout.trim() });
        return { output: result.output ?? {} };
      },
    },
  };
}

export type NodeRunners = ReturnType<typeof createNodeRunners>;
