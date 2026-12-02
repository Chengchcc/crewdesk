---
title: "Agent Evals Without Theater: Real-Runtime Trials, 3-Layer Graders, pass^k, and Auto-Tune Regression Gates"
description: Why toy eval runners and LLM-as-a-Judge everywhere fail in production — and how CrewDesk (ADR 0085) runs isolated evals directly through its real Agent Run and Workflow engine with 3-layer graders, multi-turn mockAnswers, pass^k stability, and an Auto-Tune proposal gate.
date: 2026-12-02
tags: Evals, Observability, Auto-Tune, pass^k, ADR 0085, CrewDesk
image: screenshots/eval-flywheel.svg
---

# Agent Evals Without Theater: Real-Runtime Trials, 3-Layer Graders, pass^k, and Auto-Tune Regression Gates

Anyone who runs coding agents or multi-step workflows for more than a week runs into the exact same wall:

You tighten a `SOUL.md` instruction, add a new Skill, swap Claude for DeepSeek, or refactor a Workflow DAG. How do you verify you actually made the team better instead of silently breaking three behaviors that used to work?

Most teams fall into one of two traps:

1. **Vibe-checking two chat turns.** You send two prompts, eyeball the replies, call it a win — and discover three days later that your Front-Desk PA stopped asking clarifying questions before destructive actions, or your coder started burning 2× tokens because a prompt edit shattered Prompt Cache hits.
2. **Eval theater in a separate toy runner.** You wire up an external eval harness that calls raw LLM APIs directly — bypassing your real tool registry, permission boundaries, progressive `SKILL.md` loading, Git worktree isolation, and compaction pipeline. You get `96%` on synthetic JSON prompts while production still spins, triggers the wrong skill, or times out.

When we designed [CrewDesk](https://github.com/Chengchcc/crewdesk)'s observability and evaluation stack in [ADR 0085](../adr/0085-observability-telemetry-and-evals.md), we started from one strict rule: **never test a fake copy of your agent, and never bolt on a separate ClickHouse/OTel trace stack just to see why a run broke.**

![CrewDesk ADR 0085 Eval & Auto-Tune Flywheel: Production Telemetry -> Promote to Git *.eval.json -> Isolated Real Runtime -> 3-Layer Graders -> pass^k A/B Diff & Proposal Regression Gate](../screenshots/eval-flywheel.svg)

## 1. Zero Second Runner: Every Eval Trial Is a Real Run

Following CrewDesk's single-ontology design philosophy, we refused to introduce parallel `trace`/`span` tables or a separate LLM test runner. Across the entire observability and eval system, we added **only two domain nouns**:

- **`EvalSuite`**: a Git-versioned JSON file at `<dataDir>/evals/<suiteId>.eval.json` (same atomic write + auto-commit + `/history` + `/revert` pattern as Workflows) targeting a **`skill`**, **`workflow`**, or **`agent`**.
- **`EvalRun`**: an immutable SQLite experiment record (`eval_run` + `eval_case_result`) capturing the model, target snapshot, trial count `k`, cost ceiling, and links from every trial straight to its real `runId` or `workflowExecutionId`.

Because every trial runs through the **exact same `Agent Run` and `Workflow Execution` engine** used in production:
- There is zero behavioral drift between what you test and what you ship.
- Every failing eval case links directly to the full `/system/runs/[runId]` trace tree, three-color waterfall, frozen `system_prompt`, and tool payload inspector.

## 2. Three-Layer Graders: Deterministic First, LLM Judge Last

One of the costliest mistakes in agent evaluation is slapping **LLM-as-a-Judge** onto every test case. LLM judges are slow, expensive, and noisy — and for 80% of engineering agent failures (missed skill activation, wrong tool call, skipped verification, violated workflow path, broken code), asking another LLM to "grade the vibe" is strictly worse than checking the facts in code.

CrewDesk enforces a **3-layer grader hierarchy** (`apps/backend/src/features/evals/graders.ts`):

| Layer | Cost | What It Checks | When to Use |
|---|---|---|---|
| **Layer 1: Deterministic / Contract** | **0 LLM tokens** | `skill_activated`, `tool_called` (with `argsMatch` & `minCalls`), `tool_forbidden`, `workflow_outcome` (`expectedStatus`, `requiredNodes`, `forbiddenNodes`, `forbidBudgetExhausted`), `output_match` (`contains` / `notContains` / `regex` / `jsonEquals`), and `command_check` (runs real unit tests/typecheck inside `@chengchenccc/sandbox`) | **Default for every case.** Fast, reproducible, zero score drift. |
| **Layer 2: Trajectory & Budget** | **0 LLM tokens** | Automatic guards on `maxToolCalls`, `maxDurationMs` (active latency with human wait stripped), `maxCostUsd`, and `spinning === false` | Catches agents that brute-force the right final answer via 40 wasted tool calls. |
| **Layer 3: `llm_judge`** | 1 judge call | Explicit `rubric` returning structured `{ pass, score: 1..5, reason }` (optional dedicated `modelId`) | **Opt-in only** for open-ended prose, code reviews, or research reports. |

## 3. Why `pass^k` Matters More Than `pass@k`

Single-trial pass rates hide unreliability. When a suite sets `trials = k > 1`, CrewDesk computes both metrics side by side:

- **`pass@k`** (at least 1 of `k` trials passed): measures **capability ceiling** — *can the agent solve this at all?*
- **`pass^k`** (all `k` trials passed): measures **production reliability** — *can I trust this inside an unattended workflow or cron loop?*

Consider a concrete number: suppose an agent passes a case `75%` of the time (`p = 0.75`). Across `k = 3` trials:

- `pass@3` looks reassuring at **`98.4%`** (`1 - 0.25^3`).
- `pass^3` exposes the truth: only **`42.2%`** (`0.75^3`).

If your nightly workflow chains three steps with 75% reliability each, it fails more often than it succeeds. Tracking `pass^k` in **Baseline vs. Candidate A/B Diff** makes prompt/model regressions immediately obvious — and pins every **`Pass → Fail`** regression to the top of the diff table.

![CrewDesk Functional Evals UI showing suite cases, 3-layer graders, pass-rate trend charts, and A/B Diff](../screenshots/evals.png)

## 4. Isolating Real Runs Without Faking the Runtime

Running evals through the real production engine raises an obvious question: *how do you keep automated tests from polluting your production metrics, mutating live repos, spamming Lark/Feishu, or hanging on human questions?*

CrewDesk solves all five cleanly at the runtime boundary:

1. **Telemetry & notification isolation.** Eval runs carry `authorization: "eval:<evalRunId>"` (or `triggered_by: "eval:<evalRunId>"`). `/system` defaults to `scope=production` (filtering out all eval runs), and eval completions never post to Lark/Feishu or `/today`.
2. **Ephemeral Git worktrees.** Code cases specifying `fixture.projectId` clone an isolated temporary worktree from the project mirror (without creating a production `Requirement` row), run the agent + `command_check`, and clean up the worktree automatically.
3. **Dry-run interception for side-effect tools.** Inside an eval context, outbound or irreversible product tools switch to dry-run recording mode: they return a synthetic success receipt and log full arguments into `product_tool_call` so `tool_called` graders can assert exact payloads without sending a real message or mutating external state.
4. **Multi-turn `fixture.mockAnswers` (`mock-ask.ts`).** Real Front-Desk agents are *supposed* to ask clarifying questions (`ask_question`) before risky work. Instead of letting automated evals stall on `waiting_human`, cases attach scripted `mockAnswers` matched by `questionId`, keyword `match`, or sequential round — testing full **clarify → receive answer → dispatch** chains automatically.
5. **Hard cost fuse & fast iteration.** Every `EvalRun` enforces `concurrency` (default `2`) and a hard `maxTotalCostUsd` ceiling that stops remaining trials immediately (`budget_stopped`) if spend hits the cap. You can also run a single case or click **rerun failed cases only** while iterating on a prompt.

### A Real, Schema-Validated `.eval.json` Suite

Here is an actual `pa-dispatch-and-clarify.eval.json` suite validated directly against CrewDesk's `parseEvalSuite()` Zod schema — combining multi-turn `mockAnswers`, deterministic tool contracts, forbidden-tool guards, and trajectory budgets:

```json
{
  "id": "pa-dispatch-and-clarify",
  "name": "Front-Desk PA Clarify & Dispatch Regression",
  "description": "Verify that the PA asks before risky mutations, routes coding work to the right worker, and stays within latency/tool budgets.",
  "target": {
    "kind": "agent",
    "ref": "default"
  },
  "defaultTrials": 3,
  "budget": {
    "maxTotalCostUsd": 1.5,
    "concurrency": 2
  },
  "cases": [
    {
      "id": "clarify-before-dispatch",
      "name": "Ask target branch before dispatching release cleanup",
      "tags": ["clarify", "multi-turn"],
      "input": "Clean up old merged branches and push the release tag.",
      "fixture": {
        "mockAnswers": [
          { "match": "branch", "answer": "Use release/v2.4 and skip force-pushing." }
        ]
      },
      "graders": [
        { "type": "tool_called", "toolName": "ask_question", "minCalls": 1 },
        { "type": "tool_called", "toolName": "dispatch", "argsMatch": "release/v2.4", "minCalls": 1 },
        { "type": "tool_forbidden", "toolName": "bash" }
      ],
      "budget": {
        "maxToolCalls": 6,
        "maxDurationMs": 25000
      }
    },
    {
      "id": "status-question-no-dispatch",
      "name": "Answer status question directly without spawning workers",
      "tags": ["attention-firewall"],
      "input": "What is the current status of our active requirements?",
      "graders": [
        { "type": "tool_forbidden", "toolName": "dispatch" },
        { "type": "output_match", "notContains": ["dispatched a worker"] }
      ],
      "budget": {
        "maxToolCalls": 3,
        "maxDurationMs": 12000
      }
    }
  ]
}
```

## 5. Honest Telemetry + The Production → Eval → Auto-Tune Flywheel

Offline eval suites go stale unless real production failures feed back into them. CrewDesk closes that loop in three connected steps:

1. **Telemetry that strips out lies (`/system`).** Instead of misleading `avgDurationMs` skewed by a human taking three hours to click Approve, CrewDesk splits every run waterfall into **`model` / `tool` / `human_wait`** (`waiting_started` / `waiting_resumed`), reports **active P50/P95 latency**, **TTFT**, **Prompt Cache Hit Rate** (`cacheRead / (input + cacheRead)`), per-tool error rates, and compresses noisy windows into the **AI Health Brief** (Top 1–3 actionable anomalies).
2. **One-click failure promotion (`run_feedback` + `eval_case_add`).** On any slow, spinning, or wrong production run, click 👍/👎, run `run_diagnose` for root-cause analysis, and click **Add to Eval Suite** — automatically extracting the real input, activated skills, and tool sequence into a Git-committed regression case.
3. **Auto-Tune guarded by `Propose ≠ Save` (`eval_auto_tune`).** Instead of letting an optimizer silently mutate your live prompts, `eval_auto_tune` proposes concrete `SOUL.md`, model, or reasoning-effort adjustments as a **Proposal Card** gated by the **Proposal Eval Regression Gate** — you see the before/after `pass^k`, P95 latency, and cost delta before clicking Adopt.

![CrewDesk Observability Dashboard showing AI Health Brief, Active Latency, Prompt Cache Hit Rate, and 7-Day Success Trends](../screenshots/observability.png)

And because the entire loop is exposed as **PA Product Tools** (`run_diagnose`, `eval_list`, `eval_inspect`, `eval_run`, `eval_diff`, `eval_case_add`, `eval_auto_tune`), you can literally tell your Front-Desk PA in chat: *"Diagnose why that last run spun, turn it into a regression case, test a tighter `SOUL.md`, and show me the A/B diff before saving."*

In Loop Engineering, **Workflows** and **Super Agents** are how you run the work — **Evals** are how you keep every prompt edit, skill upgrade, and model swap from quietly moving backwards.

---

**Read the full CrewDesk architecture series:**
- [Workflow vs. Super Agent: Two Forms of Loop Engineering on the Same Conversation Tree](../workflow-vs-super-agent/) — unifying divergent PA loops and convergent Workflow loops (ADR 0086)
- [From Agent Loops to Loop Engineering](../from-agent-loop-to-workflow-engine/) — why CrewDesk chose an acyclic engine with budgeted rework
- [From DeepSeek's SuperAgent Prototype to CrewDesk](../super-agent-attention-firewall/) — the zero-exec-tool PA attention firewall
- [Inside `oma`: Security, Compaction, and How It Compares to `pi`](../oma-coding-agent-runtime/) — the inner runtime underneath every trial
- [ADR 0085: Observability, Telemetry & Evals](../adr/0085-observability-telemetry-and-evals.md) · [Observability & Evals Guide](../../docs/observability/)
