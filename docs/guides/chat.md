---
title: Today & Chat Console
description: Attention-first Today Inbox (/today) and AI-native Chat Console (/chat) — @ Cite unified resource URIs, image attachments, live HTML previews, Rewind/Replay knob-tuning, and one-click eval feedback.
---

# Today & Chat Console

> **Language:** **English** · [简体中文](./chat.zh-CN.md)

The **Today Inbox** (`/today`) and **Work sessions** (`/chat`) form your attention-first command center — surfacing only decisions and verified deliverables while heavy execution runs in isolated worker sessions.

## Today Inbox (`/today`) — Attention Triage

`/today` aggregates only actionable facts across your entire team so you never poll multiple tabs:

- **Needs your decision**: open fail-closed approval gates, workflow human sign-offs, and escalated Ask questions from any conversation.
- **Active goals**: tracked Requirements currently underway with linked worker status.
- **Recent work sessions**: jump straight back into active or completed PA conversations with live running indicators.
- **Team roster**: glance at which PA and Workers are enabled or running right now.

![Today Inbox](../screenshots/today.png)

## Work Sessions (`/chat`) — AI-Native Console

Every main conversation pairs you with your **Personal Assistant (PA)**. Live updates stream over the Agent Host Protocol WebSocket (`/ws/ahp`), projecting the single SQLite `conversation_ledger`.

![Chat Console](../screenshots/chat.png)

### Anatomy of an Agent Turn

1. **Pre-stream indicator & Live Trace**: the moment you press Enter, the timeline shows an active thinking indicator; tool calls and reasoning stream cleanly above the answer without layout jump when settled.
2. **Collapsible `ReasoningTrace`**: settled turns fold thinking blocks and tool calls into one concise line (e.g., *Explored 3 items · 3 steps*). Click to inspect each step's arguments (`INPUT`) and output (`OUTPUT`).
3. **Dispatch Tree**: whenever the PA delegates to a worker, a compact dispatch tree below the turn links straight to the worker's child session and execution run.
4. **Inline Resource Chips & Live Visual Previews**: all 7 domain URIs (`artifacts://`, `requirements://`, `wiki://`, `workflows://`, `projects://`, `chats://`, `agents://`) render as clickable inline chips; HTML/SVG/image deliverables embed live sandboxed previews right inside the timeline (see [Artifacts & Live Previews](./artifacts.md)).
5. **Persistent Ask Q&A Cards**: answered HITL questions stay pinned between before/after prose so threads remain coherent after page reloads (see [Approvals & Ask HITL](./approvals.md)).

### `@ Cite` Resource Picker & Artifact-Backed Images

The composer brings AI-native context directly into every prompt:

- **`@ Cite`**: type `@` or click **@ Cite** to pick and insert canonical domain URIs (`requirements://...`, `artifacts://...`, `wiki://...`, `workflows://...`, `projects://...`, `chats://...`, `agents://...`) with live preview in the Cite pane.
- **Image Paste & Copy Persistence**: paste or drop screenshots directly into the composer. Images persist as artifacts in the ledger so reloads, forks, and replays preserve exact visual inputs.
- **Vision-Model Guard**: if you attach an image while targeting a text-only model, the composer displays a vision compatibility warning with a **one-click switch** to a vision-capable model.
- **Per-Turn Model Selector & `/ Commands`**: override the model for a turn or invoke built-in commands & role-scoped slash skills (see [Slash Commands](./slash-commands.md)).

## Rewind & Replay Knob-Tuning Workbench

CrewDesk turns chat history into a live experimentation workbench instead of a static log:

- **Rewind / Fork Experiment (`ForkExperimentBar`)**: branch from any historical message sequence (`seq`), tweak **model**, **system prompt override**, **reasoning effort**, or **tool overrides**, and replay from that exact point without touching the main conversation.
- **Clean Replay & Demo Playback (`SessionReplayBar`)**: step through or replay turns cleanly with live streaming markdown to compare before/after behavior side by side.
- **Solidify into Eval Case**: once a rewind/replay experiment reproduces a bug or proves a fix, click **Solidify to Eval** to freeze the exact input, assertions, and mock answers directly into a versioned `<dataDir>/evals/*.eval.json` regression case (see [Observability & Evals](./observability.md)).

## One-Click Feedback & Right-Rail Inspector

- **Feedback into Eval Flywheel**: hover any settled assistant turn to submit thumbs-up / thumbs-down feedback with structured tags and notes — and optionally promote a failure straight into a regression eval suite in one click.
- **Turn Actions**: **Copy** clean Markdown, **Fork** at `seq`, **Undo** (soft-delete `undone: true` from context while keeping audit history), **Regenerate**, or **Follow-up / Steer** mid-stream.
- **Resizable Right-Rail Inspector**: click any inline chip, **Expand**, or the top-right context button to inspect Requirements, Citations, or Artifacts (`360px` – `840px` draggable divider) without losing scroll position.
- **Right-Edge Turn Tick Rail**: hover the hairline ticks along the right edge on long threads to jump directly to any turn.
