---
title: Requirements, Delivery Gate & Git Wiki
description: Track durable engineering goals with Requirements, enforce independent verification via the Two-Agent Delivery Gate, and compound team knowledge in the Git-backed Wiki.
---

# Requirements, Delivery Gate & Git Wiki

> **Language:** **English** · [简体中文](./requirements-and-wiki.zh-CN.md)

Chat threads scroll away; engineering goals, verification evidence, and architectural lessons should not. CrewDesk binds **Requirements**, the **Two-Agent Delivery Gate**, and a **Git-backed Wiki** directly into the execution loop.

## Tracked Requirements (`/requirements`)

Open **Work → Requirements** to view all active and completed engineering goals across conversations.

![Tracked Requirements](../screenshots/requirements.png)

### What a Requirement Owns

Every Requirement records structured, durable product facts:

- **Goal & Constraints**: what must be achieved and what boundaries must not be crossed.
- **Acceptance Criteria**: concrete verification checks required before closing.
- **Expected Deliverables**: code branches, reports, or typed `artifacts://`.
- **Linked Graph**: every conversation, Agent Run, isolated project workspace, and artifact tied to this goal.

### Working with Requirements in Chat (`/requirement_memory`)

- When you give the PA a real multi-step objective, it uses `requirement_track` to create or update a Requirement automatically.
- Anywhere the PA references `/requirements/<id>` in chat, CrewDesk renders an interactive **Requirement Chip** showing live title and derived status; click it to inspect full criteria in the right Inspector drawer without leaving the conversation.
- Weeks later, say *"Pick up the artifact cleanup requirement"* — the PA queries `requirement_query` and resumes with full criteria, prior artifacts, and workspace context intact.

## Two-Agent Delivery Gate

A single coding agent grading its own homework is a common failure mode. CrewDesk enforces an automatic **Two-Agent Delivery Gate** on code deliveries:

1. **Coder delivers to an isolated branch**: the Coder pushes changes strictly to `agent/<runId>` and reports back with test/check evidence and typed `artifacts://`.
2. **Backend verification stamp**: if no **second distinct teammate** (such as a Reviewer or QA worker) has completed an independent check *after* the Coder's last file edit without mutating files itself, the backend automatically stamps the delivery notice as **Unverified** — the model cannot talk its way around this stamp.
3. **Clearing the gate**: once the PA dispatches an independent Reviewer to inspect the diff and test results, the delivery gate clears to **Verified**, leaving the final merge decision to you.

## Git-Backed LLM Wiki (`/wiki`)

Open **Capabilities → Wiki** to browse your team's long-term knowledge base.

![Git Wiki](../screenshots/wiki.png)

### Why a Git Wiki Instead of Vector-Only Chat Memory?

- **Human-readable & versioned**: pages are plain Markdown files committed to git — reviewable, diffable, and directly editable by humans and agents alike.
- **Source-cited (`raw/`)**: ingested external docs, investigation findings, and code references live alongside compiled topic pages so claims stay traceable to evidence.
- **CAS-safe patching**: `/wiki_manage` uses compare-and-swap version checks (`wiki_patch`) so concurrent updates never silently clobber each other.
- **Automated health lint (`wiki_lint`)**: periodically check for stale links, broken references, or orphaned pages — you can even schedule a recurring `/reminder_manage` or cron Workflow to lint the Wiki weekly.

### Everyday Wiki Workflow

1. After solving a tricky production bug or finalizing a design decision, tell your PA: *"`/wiki_manage` — record the root cause and fix pattern for our webhook idempotency design."*
2. Before dispatching a future Coder on a related task, the PA queries `wiki_query` / `wiki_read` and includes the relevant institutional lessons in the worker's brief automatically.
