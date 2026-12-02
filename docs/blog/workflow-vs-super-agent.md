---
title: "Workflow vs. Super Agent: Two Forms of Loop Engineering on the Same Conversation Tree"
description: Workflow and Super Agent are not competing camps — they are two forms of Loop Engineering (convergent fixed-path loops vs. divergent exploratory loops) whose boundary constantly shifts mid-task. Here is how CrewDesk's ADR 0086 puts both on one Host PA Conversation tree with 0-token script tool calls and seamless takeover.
date: 2026-12-02
tags: Architecture, Workflow, Super Agent, Loop Engineering, ADR 0086, CrewDesk
image: screenshots/workflow-vs-super-agent.svg
---

# Workflow vs. Super Agent: Two Forms of Loop Engineering on the Same Conversation Tree

Every team building on coding and automation agents eventually lands in the same argument:

> **"Should we orchestrate this with a deterministic Workflow DAG (like Dify, n8n, or static LangGraph graphs), or hand it to an autonomous Super Agent that plans and dispatches sub-agents on the fly?"**

Framed as an either/or choice, the debate misses the deeper truth: **Workflow and Super Agent are not opposing paradigms — they are two forms of the same discipline: Loop Engineering.**

- **Workflow is the *convergent* loop**: built for fixed, repeatable paths where the next hop and acceptance gate are known upfront — bug-fix pipelines, nightly CI sweeps, PR maker/checker verification, or chapter production. You want 0-token deterministic routing, hard attempt budgets, and cron schedules.
- **Super Agent is the *divergent* loop**: built for open-ended, exploratory work where the next step depends on what the previous step just uncovered — codebase research, root-cause investigation, architectural trade-offs, or ambiguous product specs. You need an always-on front desk that clarifies intent, pivots dynamically, and protects human attention.

And crucially, **the boundary between convergent and divergent loops is porous — it shifts *inside the same task***:

- A **divergent research loop** (Super Agent) tracks down the root cause of a flaky bug → suddenly the second half is a **convergent fix-and-verify loop** (Workflow).
- Conversely, a **convergent workflow** pauses at a human approval gate and the reviewer wants to go off-script (*"Wait, before publishing Chapter 10, jump back and rewrite Chapter 3's foreshadowing"*) → suddenly you must drop out into a **divergent loop** (Super Agent) before returning to the track.

Yet almost every tool bolts a **Workflow Studio** *beside* a **Chat Console** as two disconnected products — separate histories, separate worktrees, separate approval inboxes, and zero way to cross the boundary mid-flight.

[CrewDesk](https://github.com/Chengchcc/crewdesk) fell into a milder version of that exact trap before [ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) forced us to unify both forms of Loop Engineering onto **one conversation tree**.

![CrewDesk ADR 0086: Manual Drive (PA Autonomous Dispatch) and L3 Autopilot (Workflow DAG) sharing one Host PA Conversation, Requirement, and Git Worktree](../screenshots/workflow-vs-super-agent.svg)

## 1. The Three Seams That Split Workflow and Super Agent in Early CrewDesk

Even after we connected our Front-Desk Super Agent (PA) to our declarative Workflow engine ([ADR 0084](../adr/0084-workflow-as-pa-managed-team-sop.md)), three structural seams still betrayed that they were born as two separate systems:

1. **Orphaned worker sessions.** When the PA ran `dispatch`, every worker opened a child conversation cleanly nested under the PA's host conversation (`parentConversationId`). When a Workflow ran the exact same worker, it created a flat room (`workflow:<execId>:<nodeId>`) with `parentConversationId = null` — invisible in `/chat`'s conversation tree and missing from team token rollups.
2. **Invisible deterministic scripts.** A sandboxed `script` node (`0` LLM tokens) wrote its JSON output only into `workflow_node_run`. It never appeared on the chat timeline, and if the PA later looked at the conversation, it had no idea what the script had just verified or published.
3. **No steering wheel at HITL gates.** If a workflow parked on `waiting_human` and the human wanted a non-predefined detour, the static DAG could only follow its pre-declared edges. There was no clean way to hand the shared worktree, existing worker sessions, and live state back to the PA.

All three problems had one root cause: we were treating **Workflow** and **Super Agent** as two competing ontologies, when in business terms they are the exact same activity at two levels of automation.

## 2. The Unifying Mental Model: Manual Drive vs. L3 Autopilot

[ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) states the entire architecture in one sentence:

> **All team collaboration lives on the same `Host PA Conversation → Worker Child Sessions` tree. PA autonomous `dispatch` is manual driving; a Workflow DAG is simply an L3 autopilot script riding that same host conversation.**

Think about driving on a highway: you do not get out of your sedan and climb into a separate vehicle when you switch cruise control on or off. The steering wheel, road, and passengers stay the same — only *who decides the next hop* shifts between human-guided autonomy and deterministic rails.

Here is how CrewDesk implements that single tree (being explicit about what is **shipped today in Phase 1** versus **next in Phase 2 / Phase 3**):

### Mechanism 1 — One `hostConversationId` & Isomorphic Child Trees *(Phase 1 · Shipped)*

At execution start, `resolveExecutionOwnership()` resolves a single host PA conversation in priority order:

```text
1. explicit conversationId
2. workflow.notifyConversationId
3. latest root chat for projectId
4. latest global root chat
```

From that point on, every worker node spawned by the Workflow sets `parentConversationId = hostConversationId` and posts a lightweight `dispatchTo: { conversationId }` progress card to the host room (`trigger: false`, so it does not wake or bill the PA).

Even session reuse maps 1:1 across modes:
- Workflow `sessionMode: "per_execution"` === PA `dispatch(reuse: false)`
- Workflow `sessionMode: "shared"` === PA `dispatch(reuse: true)`

In `/chat` and in team usage telemetry, a workflow run is no longer a mysterious side-channel — it is the exact same parent-child conversation tree you already know.

### Mechanism 2 — `script` Nodes as 0-Token Synthetic Tool Calls *(Phase 1 · Shipped)*

How do you make deterministic scripts first-class citizens of a Super Agent's conversation without wasting an LLM turn just to narrate them?

When any sandboxed `script` node completes (including optional worktree `publish`), `service.ts` calls `recordSyntheticToolCall()` to append a matched pair of canonical messages directly into the host PA conversation ledger:

1. `role: "assistant"` with a `tool_use` block (`name: "workflow_script:<nodeId>"`, structured `input`)
2. `role: "tool"` with a paired `tool_result` block (structured JSON output + `is_error` flag)

Look at what that single design buys you simultaneously:
- **Zero LLM tokens, zero extra Agent Run.** Pure deterministic execution.
- **Native UI rendering.** `session-model.ts` pairs synthetic `tool_use` + `tool_result` inside `orphanTurns`, so Web `/chat` renders every script execution as a standard collapsible tool call card — no special workflow-only widget required.
- **Zero notification spam.** Because the synthetic pair carries no assistant markdown text, Lark/Feishu in `quiet` mode stays completely silent.
- **Instant PA memory on takeover.** The next time the PA wakes up in that host conversation, the script's inputs and outputs are already sitting in its native message history as normal tool calls.

### Mechanism 3 — Off-Script Takeover (`handoff_to_pa`) & Mid-Graph Resume *(Phase 2 · Planned)*

With Phase 1 putting all worker sessions and script outputs on the host PA conversation tree, Phase 2 closes the loop for real-world surprises:

- At any `waiting_human` gate, `#budget` exhaustion gate, or node failure, instead of being forced into static form buttons, the human can choose **`handoff_to_pa`** (or simply reply with free-form instructions in the host chat / Lark thread).
- The Workflow transitions cleanly to `handed_off`, **preserving the shared `Requirement`, Git worktree, worker child sessions, and synthetic script history**, and wakes the host PA with full live context.
- Once the PA finishes steering the detour, calling `workflow_run(workflowId, startNodeId, requirementId)` re-engages L3 autopilot from any node in the graph.

### Mechanism 4 — Mid-Pipeline Delivery Protection *(Phase 3 · Planned)*

When a workflow defines an explicit `publish` node (trunk merge / release step), the engine blocks intermediate `agent` nodes from calling `project_push` directly — preventing unreviewed drafts from slipping onto the main branch before passing the final gate.

## 3. Side-by-Side Comparison

| Dimension | Workflow-Only (Dify / n8n / Static DAG) | Super-Agent-Only (Free-Form Chat Router) | CrewDesk Unified Tree (ADR 0086) |
|---|---|---|---|
| **Repeatability on run #50** | High — deterministic edges & budgets | Fragile — model re-decides obvious hops & burns tokens | **High** — L3 autopilot DAG runs deterministic steps at 0 orchestration tokens |
| **Off-script surprises at HITL** | Breaks — stuck inside static enum branches | Strong — human steers in plain language | **Strong** — same host tree, shared worktree & context (`handoff_to_pa` in Phase 2) |
| **Deterministic glue scripts** | Built-in, but invisible to chat agents | Requires wrapping scripts inside an LLM turn | **0-token synthetic `tool_use`/`tool_result`** visible to both Web UI and PA |
| **Attempt audit & crash resume** | Varies; cycles often obscure history | Raw chat transcript only | **Append-only `workflow_node_run` ledger** + budgeted `rework` + `deriveRework()` |
| **Operational overhead** | Separate studio, separate inbox | One chat, no scheduled SOP guarantees | **One SQLite ledger, one `/chat` tree, one `/api/attention` inbox** |

## 4. How Real Teams Actually Use Both (Without Choosing Up Front)

The best consequence of unifying Workflow and Super Agent is that **you never have to guess which paradigm a task belongs to on Day 1**:

1. **Runs 1–2 (Manual Drive):** Start in chat with your Front-Desk PA. Clarify the messy requirements, let it `dispatch` specialist workers into an isolated worktree, and discover where the real failure modes live.
2. **Run 3+ (Compile into L3 Autopilot):** Once a pattern stabilizes — nightly CI fixes, PR maker/checker review, or a novel chapter pipeline — ask the PA to codify it via `workflow_save` (pure declarative SOPs commit straight to `<dataDir>/workflows/` Git history; `script` or `cron` changes route through a Proposal for human verification).
3. **Whenever Reality Breaks the Script (Grab the Wheel):** Because the Workflow executes inside the exact same host PA conversation, Requirement, and Git worktree, switching between deterministic SOPs and human-guided PA judgment stops being a context reset and becomes a gear shift.

---

**Read the full CrewDesk architecture series:**
- [From DeepSeek's SuperAgent Prototype to CrewDesk](../super-agent-attention-firewall/) — the zero-exec-tool PA attention firewall and single-box architecture
- [From Agent Loops to Loop Engineering](../from-agent-loop-to-workflow-engine/) — why we deleted our standalone `Loop` subsystem (ADR 0025) for an acyclic engine with budgeted rework (ADR 0042 / 0045 / 0084)
- [Inside `oma`: Security, Compaction, and How It Compares to `pi`](../oma-coding-agent-runtime/) — the inner coding agent loop running inside every worker
- [Writing a Long-Form Novel with CrewDesk](../writing-a-novel-with-crewdesk/) — our live 10-chapter sci-fi studio running this stack end-to-end
- [ADR 0086: Unify Workflow DAG and PA Dispatch](../adr/0086-unify-workflow-and-pa-dispatch.md) · [Workflows Guide](../../docs/workflows/)
