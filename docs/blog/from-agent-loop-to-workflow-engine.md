---
title: "From Agent Loops to Loop Engineering: Why CrewDesk Replaced Ad-Hoc Loops with an Acyclic Workflow Engine"
description: Inner agent loops excel at exploration, and Loop Engineering proved the leverage is designing the outer system that prompts agents. Here is why CrewDesk deleted its standalone Loop subsystem (ADR 0025) and compiled Loop Engineering into an acyclic Workflow DAG with budgeted rework attempts, parallel waves, and unified human gates.
date: 2026-12-01
tags: Workflow Engine, Loop Engineering, Agent Loop, Architecture, CrewDesk
image: screenshots/workflow-loop-architecture.svg
---

# From Agent Loops to Loop Engineering: Why CrewDesk Replaced Ad-Hoc Loops with an Acyclic Workflow Engine

Every coding agent starts from the same five-line core:

```text
while (model emits tool_call):
  result = execute(tool_call)
  messages.push(result)
```

That **inner agent loop** (`createOmaSession()` in `oma`, or the turn loop inside Claude Code / `pi`) is remarkably effective for interactive exploration. Give it a repository and a failing test, and it will grep, read, patch, re-run, and iterate until the error disappears.

Yet the moment teams try to run agents unattended — nightly CI triage, recurring dependency sweeps, multi-stage code review, or long-running content pipelines — the single inner loop hits a wall. That wall is why the **Loop Engineering** movement emerged, and why [CrewDesk](https://github.com/Chengchcc/crewdesk) ended up building (and then intentionally *deleting*) a standalone `Loop` engine before landing on a much cleaner primitive: **an acyclic Workflow DAG with budgeted rework attempts**.

![CrewDesk Workflow Engine: Inner Agent Loops inside nodes, budgeted rework edges outside, append-only SQLite attempt ledger, synthetic budget gates, and shared Requirement/Worktree infrastructure](../screenshots/workflow-loop-architecture.svg)

## 1. Where the Inner Agent Loop Breaks Down

An inner agent loop optimizes for *local discovery inside one context window*. Four structural failure modes show up as soon as you stretch it across hours or repeatable team processes:

1. **Unbounded token burn and drift.** Without an external attempt ceiling, an agent trying to fix a flaky test can spin through 40 tool calls, gradually losing the original goal as compaction trims early context.
2. **Self-grading blindness.** When the same context window writes a patch and "verifies" it, the model inherits its own assumptions and frequently rubber-stamps weak assertions.
3. **No durable pause points.** If an unattended loop hits a risky migration or an ambiguous product call at 3:00 AM, an in-memory `while` loop has nowhere clean to park, wait twelve hours for a human on their phone, and resume across a process restart.
4. **No audit ledger across retries.** Once a session finishes (or crashes), you have a single raw transcript — not structured answers to *how many rounds did this take, what failed in round 1, and who authorized round 3?*

## 2. What Loop Engineering Got Right — and What Broke When We Built a Raw `Loop` Subsystem

**Loop Engineering** — articulated by engineers like Peter Steinberger, Boris Cherny, Cobus Greyling, and Addy Osmani — named the real shift: *stop hand-prompting agents; engineer the outer control system that prompts them.*

Its core ingredients are spot-on:

| Loop Engineering Primitive | Job in the Outer Control System |
|---|---|
| **Scheduling / Automations** | Trigger discovery and triage on a cadence |
| **Isolated Worktrees** | Keep agent edits off `main` and safe from collisions |
| **Persistent Skills** | Encode team standards outside ephemeral chat history |
| **Connectors (MCP)** | Give agents scoped reach into real tools and repos |
| **Maker / Checker Sub-agents** | Split implementation from independent verification |
| **Durable State (`STATE.md` / Git)** | Maintain memory outside any single conversation |

In fact, early CrewDesk took this literally and built a dedicated **`Loop` subsystem** (`LOOP.md`, `loopStep`, `loop-generator` + `loop-verifier`, `.workflows/loop.js` metadata writebacks — documented in [ADR 0025](../adr/0025-loop-workflow-first-execution.md)).

And then **we deleted the entire `Loop` subsystem.**

Why? Running real loops in production exposed four recurring headaches:

1. **Fragile file-meta writebacks.** Letting an outer agent mutate `LOOP.md` or `.workflows/loop.js` metadata mixes *control-plane state* with *agent scratchpads*. A single formatting slip corrupted the state machine.
2. **Two parallel orchestration planes.** Having a `Loop` engine *next to* `Agent Team` and `Workflow` violated CrewDesk's core rule of minimal ontology: two systems fighting over Git worktrees, cron locks, and human approval surfaces.
3. **Silent zombie loops.** An unsupervised cron loop without a hard circuit breaker or unified inbox either burned tokens repeatedly on the same broken branch or silently wedged on a stale lock.
4. **Opaque attempt history.** When a `while` loop hides retries inside one wrapper script, the ledger cannot cleanly attribute which attempt produced which diff, why a verifier rejected it, or when a human granted an extra round.

The lesson wasn't that Loop Engineering was wrong — its primitives were right. The lesson was that **a raw outer `while` loop is the wrong runtime representation for those primitives**.

## 3. CrewDesk's Core Decision: Keep the Graph Acyclic, Re-Enter Execution (ADR 0042)

Instead of allowing arbitrary cycles in workflows — or keeping a separate `Loop` engine — CrewDesk split the responsibility cleanly along one boundary:

- **Inside an `agent` node**: keep the full **inner agent loop** (`oma`, Claude Code, `pi`, or `omp` over ACP) so the agent can explore, run commands, read stack traces, and edit code freely.
- **Outside the node**: orchestrate steps with a **strictly acyclic declarative DAG** (`packages/workflow`) backed by a **durable SQLite execution ledger** (`apps/backend/src/features/workflow`).

The centerpiece is [ADR 0042: Rework is a New Attempt, Not a Cycle](../adr/0042-workflow-rework-as-new-attempts.md):

> **The forward graph stays strictly acyclic (`topoSort` throws `GraphCycleError`). What re-enters is *execution* (appending new `workflow_node_run` rows), never the graph topology.**

Here is how a `kind: "rework"` edge actually works at runtime:

1. **Static parse-time safety.** Every `rework` edge must point strictly upstream (`descendantsOf(def, edge.to).has(edge.from)`) and **must declare a `budget: { maxAttempts, onExhausted: "fail" | "human" }`**. An unbounded rework edge is a parse error, not a runtime surprise.
2. **Append-only attempts + downstream invalidation.** When a checker node finishes and its `rework` condition evaluates true, CrewDesk marks the target node and *all of its forward descendants* as `superseded` (never deleting prior history), then appends new `workflow_node_run` rows with `{ attempt, rework: { from, reason } }` injected explicitly into the next prompt.
3. **Zero hidden loop state.** Crash recovery (`deriveRework()`) reconstructs pending rework purely from persisted `workflow_node_run` rows in SQLite. Restart the server mid-run and the attempt counter, rejection reasons, and downstream invalidations survive intact.
4. **Synthetic `#budget` human gates.** Once `attempt > maxAttempts + granted`:
   - `onExhausted: "fail"` terminates cleanly with the full round count and last rejection reason;
   - `onExhausted: "human"` parks a synthetic human gate (`${nodeId}#budget`) in `/api/attention` (Web inbox + Lark/Feishu). A human inspects the failed attempts and explicitly clicks **`grant`** (+1 round) or **`reject`**.

No unbounded loops. No overwritten history. No silent 3:00 AM token bonfires.

## 4. Mapping Every Loop Engineering Primitive to CrewDesk's Workflow Engine

Every primitive from Loop Engineering lands on a single, unified runtime mechanism — with zero parallel concepts:

| Loop Engineering Need | How CrewDesk Implements It |
|---|---|
| **Deterministic routing without `eval()`** | A **13-operator JSON-Logic whitelist** (`var`, `==`, `!=`, `>`, `>=`, `<`, `<=`, `in`, `and`, `or`, `not`, 3-arg `if`, `!!`). Unknown operators fail at parse time; routing evaluates once at node completion and **freezes into `routed_to`** (never recomputed). |
| **Sandboxed deterministic checks** | Optional `script` nodes (**disabled by default**, gated behind `WORKFLOW_SCRIPTS_ENABLED`) run inside `@chengchenccc/sandbox` with `noNetwork: true`, `denyReadDirs` blocking `.env` and `dataDir`, and an interactive `POST /api/workflow-definitions/test-script` dry-run endpoint before saving. |
| **Parallel fan-out & deterministic joins** | Per [ADR 0045](../adr/0045-parallel-waves-and-all-join.md), `computeNext()` yields ready **waves** executed concurrently via `Promise.allSettled`, then persists results deterministically in wave order. Nodes choose `join: "any"` (default) or `join: "all"`. |
| **Shared isolated worktree (Maker → Checker)** | Per [ADR 0084](../adr/0084-workflow-as-pa-managed-team-sop.md), a repo-aware execution creates **one shared `Requirement` and one Git worktree**. Every `agent` node (`fix_failure → verify_fix`) attaches to that same worktree so the verifier audits the exact diff the fixer produced — while never forcing `yolo` permissions. |
| **Dynamic worker pools & concurrency locks** | `agent` nodes can bind a fixed `agentId` **or** declare a `capability` routed dynamically via `recallWorkers`. `concurrencyPolicy` (`"forbid"`, `"per_requirement"`, `"allow"`) is enforced atomically inside a SQLite `BEGIN IMMEDIATE` transaction. |
| **Safe unattended scheduling** | `Bun.cron` watches `<dataDir>/workflows` and runs single-flight schedules with a **3-consecutive-failure circuit breaker** (`TRIGGER_CONSECUTIVE_FAILURE_LIMIT = 3`) that halts broken loops and alerts the initiating room / PA. |
| **Git-versioned SOPs + tiered PA governance** | `<dataDir>/workflows/` is its own local Git repo (`/history` and `/revert`). Your Front-Desk PA can save pure declarative SOPs (`start`/`agent`/`human`/`end`) directly via `workflow_save`; any edit introducing or modifying `script` code or `cron` triggers automatically parks a durable **Proposal** for human review. |

## 5. Compiling a Loop Engineering Pattern into a Runnable Workflow

Take one of the classic Loop Engineering patterns — a nightly CI fixer with maker/checker separation, attempt caps, and human sign-off. In CrewDesk, the entire loop compiles into one declarative `*.workflow.json` file:

```json
{
  "version": 1,
  "id": "nightly-ci-triage-and-fix",
  "meta": {
    "name": "Nightly CI Triage & Budgeted Fix",
    "description": "Loop engineering compiled into an acyclic CrewDesk workflow: scheduled trigger, capability-routed fixer, independent verifier, budgeted rework, and human escalation.",
    "tags": ["loop-engineering", "ci", "maker-checker"]
  },
  "triggers": [
    { "type": "cron", "cron": "0 3 * * *", "enabled": true }
  ],
  "concurrencyPolicy": "forbid",
  "input": [
    { "key": "branch", "type": "string", "default": "master" }
  ],
  "nodes": [
    { "id": "start", "type": "start" },
    {
      "id": "fix_failure",
      "type": "agent",
      "capability": "coding",
      "prompt": "Inspect the latest test/typecheck failures on branch {{branch}}. If rework feedback is attached from verify_fix, address the exact failing checks without weakening assertions. Return JSON with summary and changedFiles.",
      "outputSchema": {
        "type": "object",
        "required": ["summary", "changedFiles"],
        "properties": {
          "summary": { "type": "string" },
          "changedFiles": { "type": "array", "items": { "type": "string" } }
        }
      }
    },
    {
      "id": "verify_fix",
      "type": "agent",
      "capability": "review",
      "prompt": "In the same shared worktree, run typecheck, lint, and tests independently. Never trust prior claims without fresh command output. Return strict JSON: { passed, evidence, failureReason }.",
      "outputSchema": {
        "type": "object",
        "required": ["passed", "evidence", "failureReason"],
        "properties": {
          "passed": { "type": "boolean" },
          "evidence": { "type": "string" },
          "failureReason": { "type": "string" }
        }
      }
    },
    {
      "id": "human_signoff",
      "type": "human",
      "question": "Nightly fix passed independent verification. Approve to hand back PR summary, request another pass, or hold.",
      "form": {
        "decision": {
          "type": "enum",
          "label": "Decision",
          "options": ["approve", "revise", "hold"],
          "required": true
        },
        "notes": { "type": "textarea", "label": "Reviewer notes (optional)" }
      }
    },
    { "id": "done", "type": "end", "status": "success" },
    { "id": "held", "type": "end", "status": "held" }
  ],
  "edges": [
    { "from": "start", "to": "fix_failure" },
    { "from": "fix_failure", "to": "verify_fix" },
    {
      "from": "verify_fix",
      "to": "fix_failure",
      "kind": "rework",
      "when": { "==": [{ "var": "passed" }, false] },
      "budget": { "maxAttempts": 2, "onExhausted": "human" }
    },
    {
      "from": "verify_fix",
      "to": "human_signoff",
      "when": { "==": [{ "var": "passed" }, true] }
    },
    {
      "from": "human_signoff",
      "to": "fix_failure",
      "kind": "rework",
      "when": { "==": [{ "var": "decision" }, "revise"] },
      "budget": { "maxAttempts": 3, "onExhausted": "human" }
    },
    {
      "from": "human_signoff",
      "to": "done",
      "when": { "==": [{ "var": "decision" }, "approve"] }
    },
    {
      "from": "human_signoff",
      "to": "held",
      "when": { "==": [{ "var": "decision" }, "hold"] }
    }
  ]
}
```

*(Validated directly against `@chengchenccc/workflow`'s `parseWorkflow()` schema. Because it declares a `cron` trigger, if your PA drafts it via `workflow_save`, CrewDesk automatically opens a Proposal for your approval before activating the schedule.)*

Notice what happens at 3:00 AM without you writing a single line of bash glue:

- `concurrencyPolicy: "forbid"` guarantees two nightly runs never overlap.
- `fix_failure` and `verify_fix` share **one Requirement and one Git worktree** while preserving separate context windows (genuine maker/checker isolation).
- If `verify_fix` rejects the patch, `fix_failure` gets attempt 2 with the exact `failureReason` injected; if attempt 2 still fails, execution parks on `fix_failure#budget` in your morning `/today` inbox (or Lark/Feishu).
- If the cron fails 3 nights in a row, the circuit breaker trips automatically and alerts your room instead of silently burning credits all week.

## 6. Choosing the Right Level of Control (on One Conversation Tree)

A workflow engine is not a hammer for every nail. In fact, **Workflow and Super Agent are simply two forms of Loop Engineering** — a *convergent* loop for fixed, repeatable paths (bug fixes, CI sweeps, SOPs) and a *divergent* loop for open-ended exploration (research, root-cause triage, architectural trade-offs). Because real tasks cross that boundary mid-flight, [ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) puts both on the **exact same host conversation tree and shared Git worktree** (manual drive vs. L3 autopilot):

| Situation | Right CrewDesk Layer | Why |
|---|---|---|
| **One-off coding or debugging** | **Inner Agent Loop** (`oma` CLI / TUI) | Fast interactive exploration; you are right there steering. |
| **Ambiguous, one-off multi-step task** | **Manual Drive: Front-Desk PA + `dispatch`** | Non-deterministic decomposition; PA protects your attention and dispatches workers ad hoc. |
| **Repeatable SOP or scheduled loop** | **L3 Autopilot: Declarative Workflow Engine** | Rides the same host PA conversation tree with attempt budgets, 0-token synthetic script tool calls, maker/checker gates, crash-safe resume, and 3-fail circuit breakers. |

Loop Engineering taught the industry to stop treating prompts as the unit of leverage and start engineering the control loop around them. CrewDesk's bet is one step further: **the cleanest way to engineer reliable outer loops is to banish arbitrary cycles from the graph, put hard budgets on every rework edge, and anchor every attempt in the same Git + SQLite ledger your team already uses.**

---

**Further reading:**
- [Workflow vs. Super Agent: Manual Drive and L3 Autopilot on the Same Conversation Tree](../workflow-vs-super-agent/) — how ADR 0086 unifies PA `dispatch` and Workflow DAGs onto one spine
- [From DeepSeek's SuperAgent Prototype to CrewDesk](../super-agent-attention-firewall/) — how the Front-Desk PA attention firewall complements Workflow SOPs
- [Inside `oma`: Our Standalone Coding Agent Runtime](../oma-coding-agent-runtime/) — the inner agent loop running inside every `agent` node
- [Writing a Long-Form Novel with CrewDesk](../writing-a-novel-with-crewdesk/) — a live production workflow with budgeted rework, Git Wiki, and a Visual Concept Artist worker
- [Workflows Guide](../../docs/workflows/) & [Workflow Engine Architecture](../architecture/workflow.md) — full DSL guide and technical contract of `packages/workflow` and `features/workflow`
