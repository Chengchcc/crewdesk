---
title: From DeepSeek's SuperAgent Prototype to CrewDesk: Designing an Attention Firewall for Coding Agents
description: DeepSeek's open-source SuperAgent prototype nailed the real bottleneck of multi-agent development — human attention. Here is how CrewDesk turns that idea into a concrete architecture where the front desk has zero bash or file-write tools.
date: 2026-12-02
tags: Architecture, Super Agent, DeepSeek, Attention Management, CrewDesk
image: screenshots/social-preview.png
---

# From DeepSeek's SuperAgent Prototype to CrewDesk: Designing an Attention Firewall for Coding Agents

When DeepSeek released its open-source **SuperAgent research prototype** (`dsh-superagent`), one line in its framing stuck with me:

> *"Take as little human attention as possible, and give as much value as possible."*

Most of the AI coding conversation was still obsessing over benchmark scores and bigger context windows. DeepSeek's prototype pointed at a much more immediate wall: **a human engineer can only supervise roughly 3 to 5 concurrent agent sessions before context degrades and tasks start colliding.** Their answer was a two-layer **Router + Worker** split — an always-on router listening to collaboration channels (like GitHub or Lark/Feishu), filtering noise, and spawning isolated, task-scoped workers that report back instead of constantly pinging the human.

That prototype articulated the right problem. When I tried to push the same idea from a research prototype into a console I could actually live inside every day, four harder engineering gaps surfaced right away:

1. **Prompt-only boundaries leak.** If the front-desk router/assistant still holds `bash` or file-write tools, one ambiguous reply eventually makes it bypass delegation and mutate your working tree directly.
2. **Parallel workers create verification debt.** Five isolated workers finishing at once just turns "coding work" into "reviewing five unverified diffs" unless verification is built into the delivery loop.
3. **Autonomous mutations erode trust.** Agents tweaking configs, workflows, or running destructive shell commands silently makes you babysit them again — which defeats the entire point of saving attention.
4. **Raw telemetry recreates terminal noise.** Replacing four terminal tabs with a wall of trace logs just moves the noise into a browser.

[CrewDesk](https://github.com/Chengchcc/crewdesk) is our attempt to close those four gaps on a single Bun + SQLite stack.

## Attention Management: Six Mechanisms Enforced in Code

Instead of treating attention management as a UI theme or a system-prompt suggestion, CrewDesk enforces six concrete mechanisms across the runtime and backend:

### 1. The PA Attention Firewall (Physically Zero Execution Tools)

CrewDesk splits the team in the tool registry:

- **One Front-Desk Super Agent (Personal Assistant / PA)** owns your main conversation, turns rough intent into tracked **Requirements**, selects workers by capability, answers routine worker blockers from Requirements and the shared Git Wiki, and compiles durable lessons.
- **Specialist Workers** (Coder, Reviewer, Researcher) execute in isolated child conversations and isolated git project copies.

The non-negotiable invariant: **the PA physically has no `bash`, `read`, `write`, `edit`, or `eval` tools.** It literally cannot inspect or patch your repo directly. Casual architecture discussions stay completely safe from accidental edits, and compiler retries stay buried inside the worker's child session rather than flooding your main chat.

### 2. `/today` Triage Inbox

Instead of polling open chats to figure out what is blocked, `/today` collects only what actually requires human judgment: pending approval gates, unanswered Ask Q&A cards, active goals (Requirements), recent work sessions, and the team roster.

![CrewDesk Today inbox showing pending human decisions, active goals, and the PA + Worker team roster](../screenshots/today.png)

### 3. Persistent Ask Q&A & Fail-Closed Approvals

When a worker hits a blocker, it escalates to the PA first. If the Requirement brief or Git Wiki already answers it, the PA replies without interrupting you. Only genuinely irreducible human calls surface as persistent **Ask Q&A cards**. High-risk shell or filesystem actions pause on **fail-closed approval cards** — if nobody responds before timeout, the action is automatically denied.

### 4. Two-Agent Delivery Gate

Workers can only push to `agent/<runId>` branches (pushing `main` or `master` is rejected in code). Until a second independent worker (such as a Reviewer) audits the diff and verifies tests, the backend automatically stamps the delivery **Unverified**. You spend attention reviewing verified deliverables instead of chasing half-baked patches.

![CrewDesk chat console showing an inline HTML delivery-gate report and verified second-agent sign-off](../screenshots/chat.png)

### 5. `Propose ≠ Save` + Eval Regression Gate

You can operate the entire CrewDesk control plane through chat — editing team rosters, project bindings, workflow DAGs, or Auto-Tune patches via 11 role-scoped Skills backed by per-Run Product MCP servers. Every mutation returns a field-by-field **Proposal Card** (and agent changes run through an Eval Regression Gate) rather than silently overwriting live config.

### 6. Quiet Handoffs & Zero-Log AI Health Brief

On Lark/Feishu and Web, internal worker-to-PA handoffs stay quiet so your phone is not buzzing on every intermediate step. And on `/system`, instead of making you scan raw logs, the **AI Health Brief** compresses each observability window into the Top 1–3 actionable anomalies (with active latency stripping out human wait time).

## System Architecture

CrewDesk deliberately avoids Docker Compose sprawl, Postgres, and Redis. One Bun runtime and one SQLite database (WAL mode) act as the single source of truth across every surface:

```text
+-------------------------------------------------------------------+
|  L1: Surfaces                                                     |
|  Web Console (Next.js)  |  Lark/Feishu Bot  |  oma TUI / Coding   |
+-------------------------------------------------------------------+
                    |  HTTP + AHP WebSocket (/ws/ahp, 1-time ticket)
                    v
+-------------------------------------------------------------------+
|  L2: Product Backend (Elysia + SQLite WAL, 33 tables)             |
|  - Conversation Ledger (canonical truth + branch projection)      |
|  - Requirements, Approvals (fail-closed), Two-Agent Delivery Gate |
|  - Workflow DAG Engine, Reminders, Functional Evals & Auto-Tune   |
|  - Per-Run Product MCP Servers (single-Run bearer tokens)         |
+-------------------------------------------------------------------+
                    |  L3: ACP stdio child-process boundary
          +---------+-----------------------------------+
          |                                             |
          v                                             v
+-----------------------------+     +-------------------------------+
|  Front Desk: Super Agent    |     |  Isolated Workshops (Workers) |
|  (Personal Assistant / PA)  |     |  Coder / Reviewer / Researcher|
|  - ZERO bash / write / read |     |  - Isolated git copy per req  |
|  - Product MCP tools only   |     |  - Push locked to agent/<id>  |
|  - Reads & compiles Wiki    |     |  - OS sandbox + deny rules    |
+-----------------------------+     +-------------------------------+
                                                    |
                                                    v
                                    +-------------------------------+
                                    |  Shared Git-Backed Wiki       |
                                    |  (source-cited durable memory)|
                                    +-------------------------------+
```

### Key Architectural Boundaries

- **One Ledger, Every Surface in Sync**: Web Console, Lark/Feishu interactive cards, and terminal coding sessions all project the same SQLite ledger via AHP (Agent Host Protocol) WebSockets. Code (`~/.oma/gateway/`) and state (`~/.oma/gateway-data/`) stay strictly separated so upgrades never touch your history.
- **One-Shot ACP Child Processes**: Each agent Run spawns over a unified stdio ACP boundary with per-Run scoped Product MCP tokens that are revoked immediately on settle.
- **Honest Maturity Note on Multi-Harness Support**: The ACP rail wires up four coding harnesses (`oma`, Claude Code, `pi`, `omp`), **and to be completely candid: our built-in [`oma`](../oma-coding-agent-runtime/) runtime is the one battle-tested daily in production.** The Claude Code, `pi`, and `omp` adapters exist on the same boundary, but have not yet had full live production mileage — they are experimental today, and community testing or PRs there are very welcome.

## Try It Locally in Two Commands

CrewDesk is MIT licensed and runs on a single box:

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up
```

Open `http://127.0.0.1:3001/login` with the password printed by `oma gateway up`. Next up, if you want to inspect the standalone coding runtime powering the workers — including its OS sandboxing, permission classifier, compaction pipeline, and how it compares to `pi` — read [Inside oma: Security, Compaction, and How It Compares to pi](../oma-coding-agent-runtime/).
