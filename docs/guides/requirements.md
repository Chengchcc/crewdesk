---
title: Requirements & Delivery Gate
description: Track durable goals, constraints, and acceptance criteria in /requirements, and enforce independent code verification with the Two-Agent Delivery Gate.
---

# Requirements & Delivery Gate

> **Language:** **English** · [简体中文](./requirements.zh-CN.md)

Chat threads scroll out of sight; engineering goals and verification standards should stay structured and auditable across weeks. CrewDesk binds **Requirements** and the **Two-Agent Delivery Gate** directly into every delivery.

![Tracked Requirements](../screenshots/requirements.png)

## Tracked Requirements (`/requirements`)

Open **Work → Requirements** to inspect all open and completed engineering goals.

### What Every Requirement Records

- **Goal & Constraints**: what must be delivered and what invariants must hold.
- **Acceptance Criteria**: explicit checks required before closing.
- **Expected Deliverables**: target branches, reports, or typed `artifacts://`.
- **Linked Provenance**: every conversation, Agent Run, requirement-owned git workspace, and artifact connected to this goal.

### Managing Requirements in Chat (`/requirement_memory`)

- The PA calls `requirement_track` to create or update a Requirement whenever you start a multi-step engineering objective.
- Every `/requirements/<id>` link in chat renders as an interactive **Requirement Chip** with live title and derived status; click it to inspect full details in the right Inspector drawer.
- Resume stalled work anytime by asking *"Pick up the artifact cleanup requirement"* — the PA calls `requirement_query` and restores full constraints, linked artifacts, and workspace context.

## Two-Agent Delivery Gate

A single coding agent grading its own work routinely misses subtle regressions. CrewDesk enforces a deterministic **Two-Agent Delivery Gate** in the backend:

1. **Coder delivers on `agent/<runId>`**: the worker pushes changes only to an isolated branch and uploads verification evidence / `artifacts://`.
2. **Automatic verification stamp**: unless a **second distinct teammate** (such as a Reviewer or QA worker) has completed an independent read-only check *after* the Coder's final file edit, the backend stamps the delivery **Unverified**. The model cannot talk around this rule.
3. **Clearing the gate**: once an independent Reviewer inspects the diff and tests without modifying files, the delivery gate marks the run **Verified** so you can merge with confidence.
