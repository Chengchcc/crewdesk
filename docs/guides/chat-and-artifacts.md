---
title: Chat Console, HITL & Artifacts
description: Deep guide to Today Inbox, Work sessions, slash commands, model switching, Ask Q&A cards, fail-closed approvals, and inline artifact previews.
---

# Chat Console, HITL & Artifacts

> **Language:** **English** · [简体中文](./chat-and-artifacts.zh-CN.md)

The **Today Inbox** (`/today`) and **Work sessions** (`/chat`) are where you direct your Personal Assistant (PA), respond to human-in-the-loop (HITL) decisions, and inspect deliverables without drowning in terminal output.

## Today Inbox (`/today`)

Open `/today` as your daily cockpit. It surfaces only what requires human attention:

- **Pending decisions**: open approval gates and escalated worker questions across all conversations.
- **Active goals**: tracked Requirements currently in progress.
- **Work sessions**: recent conversations with live running status indicators.
- **Team roster**: live availability of your PA and specialist workers.

![Today Inbox](../screenshots/today.png)

## Work Sessions (`/chat`)

Every conversation pairs you with your **Personal Assistant (PA)** at the front desk. Because the PA has no `bash` or file-write tools, your main thread stays focused on decisions, plans, and deliverables while heavy execution runs inside isolated worker child sessions.

![Chat Console](../screenshots/chat.png)

### How a Multi-Step Turn Reads

1. **Collapsible Execution Trace**: While a run is active, live thinking and tool steps stream into a compact trace above the reply. Once settled, tool steps collapse into a semantic summary (e.g. *Explored 3 items · 3 steps*) that you can expand anytime to inspect raw tool `INPUT` and `OUTPUT`.
2. **Dispatch Tree**: When the PA delegates work to a Coder, Reviewer, or Researcher, a nested dispatch summary links directly to the worker's child conversation and run trace.
3. **Inline Entity Chips**: Mentions of Requirements (`/requirements/<id>`) and deliverables (`artifacts://<folder>/<filename>`) render as clickable inline chips — never raw protocol URLs. Click any chip to open its detail view in the resizable right-hand **Inspector** drawer.
4. **Message Actions**: Hover any settled turn to **Copy**, **Fork** into a new conversation from that exact point, **Undo** (soft-delete from context), or **Regenerate** the latest reply.

## Slash Commands & Skills

Type `/` in the composer or click **/ Commands** to open built-in session commands alongside role-scoped skills:

| Command | Scope | Behavior |
|---|---|---|
| `/clear` | Local session | Clears the agent's working session memory while keeping your visible chat history intact. |
| `/compact` | Context window | Summarizes older turns to free context window space on long threads. |
| `/stop` | Active run | Sends an abort signal to the currently running agent turn. |
| `/title <new title>` | Conversation | Renames the conversation immediately in both header and sidebar. |
| `/export` | Local download | Exports the conversation transcript as a Markdown file. |
| `/help` | Local toast | Lists all built-in slash commands. |
| `/member_manage`, `/project_manage`, `/requirement_memory`, `/team_dispatch`, `/wiki_manage`, `/reminder_manage`, `/workflow_design` | PA Skills | Invokes the corresponding progressive skill and its Product MCP tools. |

## Per-Turn Model Switching

Click the **Model** button in the bottom-left corner of the composer to override the harness or model for the next turn:

- Select **Agent default** to follow the agent's saved configuration.
- Pick any available harness (`oma`, Claude Code, `pi`, `omp`) and model (e.g. `anthropic/claude-opus-4-8`, `deepseek/deepseek-v4-pro`) to override a single turn or troubleshooting session without mutating the agent's config file.
- Every run records the exact harness, model, and token usage in `/system` Observability.

## Human-in-the-Loop (HITL) Cards

CrewDesk persists every human decision in SQLite (`pending_action`) before showing it in the UI — nothing disappears on page refresh or backend restart.

### Ask Q&A Cards (`ask_question`)

When the PA or a worker needs a product decision (such as a cron schedule, retention window, or architecture trade-off), it pauses and renders an interactive **AskQuestionCard** supporting single-select, multi-select, and freeform custom answers.

- Draft answers auto-save while you type.
- Once submitted, the card collapses into a permanent **Answered Q&A card** showing the original question(s) and your chosen option labels right between the before/after replies — surviving page reloads and keeping the thread auditable.

### Fail-Closed Approval Cards

High-risk tool calls (controlled by per-agent `permissionMode = "ask"`, irreversible declared risk, or out-of-scope policy triggers) pause on an **Approval Card** showing the tool name, arguments, and reason:

- **Approve** resumes the parked run immediately.
- **Deny** rejects the tool call and hands the denial back to the model.
- **Timeout = Deny**: if an approval expires unanswered, the runtime fails closed and denies the call.

## Artifacts & Live Previews (`/artifacts`)

Workers and workflows publish deliverables via `artifact_upload` under `artifacts://<folder>/<filename>`, with automatic SHA-256 content ledger verification.

### Inline Visual Previews in Chat

Deliverables produced in a turn appear directly beneath the reply:

- **HTML (`.html`, `.htm`)**: renders live inside a capped `280px` sandboxed `<iframe sandbox="allow-scripts">` (opaque origin — no `allow-same-origin`, preventing cookie/DOM access) with inline **Preview / Source** toggle, **Expand** into the full-height right Inspector drawer, and **Download**.
- **SVG & Images (`.svg`, `.png`, `.jpg`, `.gif`, `.webp`)**: renders centered inline with natural proportions and one-click **Expand**.
- **Markdown, JSON, PDF & Text**: renders as a compact row card; clicking **Preview** opens formatted Markdown, 2-space pretty-printed JSON, or an embedded PDF viewer in the Inspector drawer.

### Evidence Gallery (`/artifacts`)

Open **Work → Artifacts** to browse every artifact across the workspace:

- Filter by category (**All**, **Documents**, **Changes**, **Visual**, **Other**), folder, or search query.
- Upload files manually with **Upload** to feed them into conversations or workflows.
- Every artifact retains its provenance (agent, run, conversation, requirement) and SHA-256 verification status.
