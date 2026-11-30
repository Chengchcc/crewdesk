---
title: CrewDesk User Guide
description: Practical end-to-end guide to installing, configuring, and operating your self-hosted CrewDesk AI engineering team.
---

# CrewDesk User Guide

> **Language:** **English** · [简体中文](./user-guide.zh-CN.md)

This guide covers how to install CrewDesk, configure your model providers and team, run daily work through the Personal Assistant (PA), review proposals and approvals, orchestrate Agentic Workflows, and operate the standalone `oma` CLI.

## 1. Install & First Launch

### Option A — Prebuilt CLI + Gateway (Recommended)

Install `oma` together with the prebuilt backend + web bundle (requires `tar` and `zstd`; Bun is installed automatically if absent):

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up        # foreground; use `oma gateway up -d` for background
```

When the gateway starts:

1. Open `http://127.0.0.1:3001/login`.
2. Sign in with the one-time password printed in your terminal (stored with `0600` permissions in `~/.oma/gateway-secrets.json`).
3. To view status or retrieve the password later, run `oma gateway status`. To rotate it, use **Settings → Login password** or run `oma gateway passwd`.

Code lives in `~/.oma/gateway/` while SQLite data and workspaces live in `~/.oma/gateway-data/`, so running `oma update` upgrades code without touching your data.

### Option B — Run from Source

If you are developing or customizing CrewDesk locally, see the [Development Guide](./development.md) or run:

```bash
git clone https://github.com/Chengchcc/crewdesk.git
cd crewdesk
bun install
export ANTHROPIC_API_KEY=sk-ant-...
bun run dev
```

## 2. Configure Providers & Optional Lark Bot

### LLM Providers

CrewDesk supports **Anthropic**, **OpenAI**, **DeepSeek**, **Groq**, **OpenRouter**, and custom OpenAI/Anthropic-compatible endpoints.

1. Open **System → Settings** (`/system/settings`) in the Web console to configure provider API keys and default models (keys are stored server-side and masked on every HTTP read).
2. For custom providers or local gateways, edit `~/.oma/models.yml`. Spawned agent subprocesses read model configs strictly from `$OMA_HOME/models.yml`, isolated from agent-writable workspaces.

### Optional: Connect Lark / Feishu

To talk to your PA from mobile or desktop Lark/Feishu and stay in sync with the Web console:

1. Open **System → Channels** (`/channels`) and follow the Lark bot setup wizard.
2. Add your Lark `open_id` to `allowed_senders` — inbound messages from unlisted senders and bot-authored messages are rejected automatically.

## 3. Core Mental Model

CrewDesk splits responsibilities across three clear boundaries enforced in code:

| Surface / Concept | What it is for |
|---|---|
| **Today Inbox** (`/today`) | Your front page: pending approvals & questions, active Requirements, recent sessions, and live team status. |
| **Personal Assistant (PA)** | Your front-desk coordinator in **Work sessions** (`/chat`). Physically has no `bash` or repo write tools — it clarifies intent, tracks Requirements, dispatches workers, and compiles Wiki knowledge. |
| **Specialist Workers** | Execution teammates (**Coder**, **Reviewer**, **Researcher**, …) running in isolated child sessions and isolated git copies. Each worker can use **`oma`**, **Claude Code**, **`pi`**, or **`omp`**. |
| **Requirements** (`/requirements`) | Durable goals with constraints, acceptance criteria, linked runs, worktrees, and artifacts. |
| **Artifacts** (`/artifacts`) | Typed deliverables addressed as `artifacts://<folder>/<filename>` with SHA-256 integrity tracking and inline previews (Markdown, sandboxed HTML, SVG, images, JSON, PDF). |
| **Git Wiki** (`/wiki`) | Product-level Markdown knowledge base stored in git with raw source citations and CAS-safe patching. |

![Today Inbox](../screenshots/today.png)

## 4. Daily Work in Chat Console

Open **Work sessions** (`/chat`) to start a conversation with your Personal Assistant.

![Chat Console](../screenshots/chat.png)

### Asking the PA to Deliver a Task

Describe the outcome you want rather than micro-managing shell steps, for example:

> *"Harden `/webhooks/stripe` with atomic idempotency keys, add regression tests, and have Security Reviewer verify the diff before reporting back."*

Behind the scenes, the PA will:

1. Record a tracked **Requirement** (goal + acceptance criteria).
2. Dispatch a **Coder** worker into an isolated git copy.
3. Answer worker clarifying questions from context/Wiki, or surface a persistent **Ask Q&A card** to you when a product decision is needed.
4. Pause high-risk tool calls on a **fail-closed Approval card** (timeout defaults to deny).
5. Stamp deliveries as **Unverified** unless a second independent worker (e.g., **Reviewer**) inspects and verifies the branch.

### Slash Commands & Model Switching

In the chat composer:

- Type `/` or click **/ Commands** to open built-in session commands and role-scoped skills:
  - `/clear` — clear agent session memory while keeping chat history
  - `/compact` — summarize older turns to reclaim context window
  - `/stop` — abort the currently running agent turn
  - `/title <text>` — rename the conversation
  - `/export` — download the conversation transcript as Markdown
  - `/help` — show available commands
- Click **Model** in the bottom-left of the composer to override the harness or model for the next turn without modifying the agent's saved configuration.

### Inline Chips, Visual Previews & Inspector

- Requirement links and `artifacts://` deliverables render as clickable inline chips — click any chip to inspect full details in the resizable right-hand **Inspector** drawer.
- Visual artifacts (**HTML**, **SVG**, **PNG/JPG/WebP**) render directly inline inside the turn (HTML runs inside a `sandbox="allow-scripts"` iframe with **Preview / Source** toggle and **Expand** button).
- Answered **Ask Q&A** cards stay pinned at their exact chronological spot across refreshes so long multi-decision threads remain easy to audit.

## 5. Operating the Console via Chat (Skills + Propose ≠ Save)

Every resource editor (**Team**, **Projects**, **Workflows**) includes a side-panel PA chat. Instead of filling out every form field manually, invoke a slash skill:

| Slash Skill | Role | What it does |
|---|---|---|
| `/member_manage` | PA | Inspect the roster and propose adding or updating a teammate's harness, model, role, or write-path guardrails. |
| `/project_manage` | PA | Register Git repositories and propose binding/unbinding projects to workers. |
| `/requirement_memory` | PA | Create, update, and recall tracked Requirements across sessions. |
| `/team_dispatch` | PA | Plan multi-step work, dispatch/steer/cancel live workers, and inspect artifacts. |
| `/wiki_manage` | PA | Search, ingest source citations, CAS-patch pages, and lint the Git Wiki. |
| `/reminder_manage` | PA | Schedule one-shot or recurring UTC cron reminders in the current conversation. |
| `/workflow_design` | PA & Worker | Generate schema-validated `*.workflow.json` DAGs directly into the visual editor. |
| `/worker_delivery` | Worker | Push changes to `agent/<runId>`, upload typed artifacts, and report verification status. |
| `/agent_doctor` | Worker | Audit another teammate's context drift against canonical ledger facts. |
| `/agent_fanout` | Worker | Fan out parallel subagent batches (up to 64 items / 8 concurrent) or orchestration scripts. |

**Key safety rule — Propose ≠ Save:** control-plane skills never silently overwrite your saved configuration. Every change arrives as a field-by-field **Proposal Card** where you click **Adopt to form**, review the diff, and explicitly click **Save**.

## 6. Managing Your Team, Projects & Coding Terminals

### Team & Harnesses (`/team`)

Open **Team & Projects → Members** to inspect or edit teammates:

- Assign each worker its preferred harness: **`oma`**, **Claude Code**, **`pi`**, or **`omp`**.
- Customize each member's persona (`SOUL.md`), attached skill packs (`/team/skills`), external MCP servers (`/team/mcp`), and tool policies (`ask` / `auto` / `deny`, `deny_write_paths`, `deny_commands`).

![Multi-Harness Team](../screenshots/team.png)

### Projects & Worktree Terminals (`/team/projects`, `/coding`)

1. Register a local or remote Git repository under **Projects** and bind it to the workers that should access it.
2. Workers execute inside isolated git copies and may only push to `agent/<runId>` branches (pushing `main` or `master` is rejected).
3. Open **Coding** (`/coding`) anytime to attach an interactive in-browser PTY terminal directly to an agent's worktree.

## 7. Agentic Workflows & Reminders

Open **Workflows** (`/workflows`) to build repeatable multi-step automations:

![Workflow DAG](../screenshots/workflow-execution.png)

- **Node types**:
  - `start` / `end` — entry and terminal states
  - `agent` — dispatches an Agent Run constrained by an optional JSON `outputSchema`
  - `script` — runs inside `bubblewrap` / `sandbox-exec` (opt-in via `WORKFLOW_SCRIPTS_ENABLED=1`, no network, no access to `dataDir` or `.env`)
  - `human` — pauses execution on a web approval/input form
- **Routing & triggers**: define conditional edges with JSON-Logic (frozen at node completion into `CompletionRecord.routedTo`) and attach UTC cron triggers for scheduled runs.
- Use `/workflow_design` in the editor's side-panel chat to draft and validate a DAG before saving.

## 8. Git-Backed Wiki

Open **Capabilities → Wiki** (`/wiki`) to browse compiled architectural notes, operational runbooks, and project lessons.

![Git Wiki](../screenshots/wiki.png)

- Ask the PA to run `/wiki_manage` after finishing a complex investigation so decisions and root causes are committed to git with raw source citations instead of getting buried in old chat threads.

## 9. Standalone `oma` CLI & TUI

`oma` works both as CrewDesk's built-in ACP harness and as a standalone terminal agent:

```bash
oma                                               # launch interactive TUI in current directory
oma -p "Summarize docs/architecture/README.md"    # run a one-shot prompt
oma gateway up -d                                 # start backend + web in background
oma gateway status                                # inspect version, health, and login password
oma gateway down                                  # stop background gateway
oma update --check                                # check for newer CLI + gateway releases
```

![Oma TUI](../screenshots/oma-tui-mermaid.png)

## 10. Security & Troubleshooting

- **Threat model**: CrewDesk is designed for a **single-operator, localhost/self-hosted** setup (`127.0.0.1` by default). Do not expose it directly to the public internet as a multi-tenant service. See [Security Model](../architecture/security-model.md) for details.
- **Observability** (`/system`): inspect live run traces, token usage, latency, eval suites, and execution timelines.
- **Reset login password**: run `oma gateway passwd` (prebuilt gateway) or `bash scripts/reset-login-password.sh` (source install) and restart the backend.
- **Need deeper internals?** Read [System Overview](../architecture/system-overview.md) or [Design Philosophy](../architecture/design-philosophy.md).
