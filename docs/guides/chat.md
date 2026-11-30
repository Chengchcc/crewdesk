---
title: Today & Chat Console
description: Navigate Today Inbox (/today) and Work sessions (/chat), read collapsible reasoning traces and dispatch trees, use the right-rail Inspector, and fork or undo turns.
---

# Today & Chat Console

> **Language:** **English** · [简体中文](./chat.zh-CN.md)

The **Today Inbox** (`/today`) and **Work sessions** (`/chat`) form your daily command center — keeping your attention on decisions and deliverables while heavy execution happens in isolated worker sessions.

## Today Inbox (`/today`)

`/today` aggregates only actionable facts across your entire team:

- **Needs your decision**: open fail-closed approval gates and escalated Ask questions from any conversation or workflow.
- **Active goals**: tracked Requirements currently underway.
- **Recent work sessions**: jump back into active or completed PA conversations with live running indicators.
- **Team status**: see which teammates are idle or executing right now.

![Today Inbox](../screenshots/today.png)

## Work Sessions (`/chat`)

Every main conversation pairs you with your **Personal Assistant (PA)**. Live updates stream over the Agent Host Protocol WebSocket (`/ws/ahp`), projecting the single SQLite `conversation_ledger`.

![Chat Console](../screenshots/chat.png)

### Anatomy of an Agent Turn

1. **Pre-stream indicator & Live Trace**: the moment you press Enter, the timeline shows an active thinking indicator; tool calls and reasoning stream cleanly above the answer without shifting layout when the turn settles.
2. **Collapsible `ReasoningTrace`**: settled turns fold thinking blocks and tool calls into a concise semantic line (e.g., *Explored 3 items · 3 steps*). Click to inspect each step's arguments (`INPUT`) and truncated output (`OUTPUT`).
3. **Dispatch Tree**: whenever the PA delegates to a worker, a compact dispatch tree below the turn links straight to the worker's child conversation and execution run.
4. **Inline Entity Chips & Previews**: `/requirements/<id>` and `artifacts://...` mentions render as clickable inline chips; visual deliverables (HTML, SVG, images) embed live capped previews directly beneath the reply (see [Artifacts & Live Previews](./artifacts.md)).
5. **Persistent Ask Q&A Cards**: answered HITL questions stay pinned right between the before/after prose so threads remain coherent after page reloads (see [Approvals & Ask HITL](./approvals.md)).

## Right-Rail Inspector Drawer

Click any inline Requirement chip, Artifact chip, **Expand** button, or the top-right context button to open the resizable right-hand **Inspector** drawer:

- Drag the divider edge to adjust width (`360px` – `840px`, clamped safely to the viewport).
- Inspect Requirements (goal, constraints, acceptance criteria, linked runs) or Artifacts (sandboxed HTML with Preview/Source toggle, SVG/images, formatted JSON, rendered Markdown, PDF) without losing your scroll position in chat.

## Turn Actions & Navigation

- **Right-edge turn tick rail**: in multi-turn conversations, hover the hairline ticks along the right edge to jump straight to any turn.
- **Hover actions** on settled turns:
  - **Copy**: copy the clean Markdown reply.
  - **Fork**: branch a brand-new conversation from that exact ledger sequence (`seq`).
  - **Undo**: soft-delete a turn (`undone: true`) from agent context while preserving the audit record.
  - **Regenerate**: re-run the latest agent turn from the preceding user prompt.
- **Follow-up / Steer**: while a run is still streaming, you can type a follow-up or steering message directly into the composer without waiting for the run to finish.
