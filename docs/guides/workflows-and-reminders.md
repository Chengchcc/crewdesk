---
title: Agentic Workflows & Reminders
description: Build visual DAG workflows with agent, sandboxed script, and human-in-the-loop nodes, JSON-Logic routing, cron triggers, and conversational reminders.
---

# Agentic Workflows & Reminders

> **Language:** **English** · [简体中文](./workflows-and-reminders.zh-CN.md)

When a multi-step routine should run repeatably — nightly audits, weekly Wiki linting, release verification checklists, or triage pipelines — turn it into a declarative **Agentic Workflow** (`/workflows`) or a conversational **Reminder**.

## Visual DAG Editor (`/workflows`)

Open **Work → Workflows** to create, edit, run, and monitor workflow DAGs (`*.workflow.json`).

![Workflow DAG](../screenshots/workflow-execution.png)

### The 5 Node Types

| Node Type | Purpose | Key Options |
|---|---|---|
| **`start`** | Entry point and workflow inputs | Declares initial inputs and artifact addresses. |
| **`agent`** | Dispatches an Agent Run | Chooses `agentId`, optional `model` override, prompt template, and an optional JSON `outputSchema` to constrain structured output. |
| **`script`** | Runs deterministic code inside a sandbox | Executes in `bubblewrap` (Linux) or `sandbox-exec` (macOS) with no network access, isolated PID namespace, and no read access to `dataDir` or `.env`. Opt-in via `WORKFLOW_SCRIPTS_ENABLED=1`. |
| **`human`** | Human-in-the-loop gate or form | Pauses execution (`waiting_human`) and renders a web approval or structured question form in the execution trace & Today Inbox. |
| **`end`** | Terminal success or failure state | Records final status and outputs. |

### Conditional Routing & Join Semantics

- **JSON-Logic edges**: attach conditions to outgoing edges so a workflow can branch cleanly based on an `agent` node's structured output or a `human` node's decision.
- **Frozen routing**: conditional edges evaluate once at node completion and freeze into `CompletionRecord.routedTo` — replaying or inspecting a past execution never re-evaluates stale conditions.
- **Join semantics**: converging branches use `any-of` join semantics.
- **Typed artifact handoffs**: nodes pass `artifacts://<folder>/<filename>` URLs downstream so reports, diffs, and JSON payloads flow deterministically between stages.

## Drafting Workflows via Chat (`/workflow_design`)

Every workflow editor embeds a live **PA side-panel**:

1. Open a workflow (or start a new one) and invoke `/workflow_design` in the side panel, e.g.:
   > *"`/workflow_design` — every Sunday at 03:00 UTC, lint the Git Wiki, ask a human gate before applying fixes, and upload an audit summary artifact."*
2. The PA drafts the DAG and validates it through `parseWorkflow` (the exact schema validator used by the runtime).
3. Following **Propose ≠ Save**, the draft lands as an unsaved proposal in the editor — review every node, edge, and cron trigger on the canvas, then press **Save** (`Ctrl+S` / `Cmd+S`) to activate it.

## Cron Triggers & Execution Traces

- **Scheduled runs**: attach UTC cron triggers directly in the workflow's Trigger panel (e.g. `0 4 * * *` for daily at 04:00 UTC).
- **Live execution view** (`/workflows/<id>/executions/<executionId>`): watch node-by-node progress over SSE, inspect each node's inputs/outputs/artifacts, respond to `human` gates inline, or cancel a running execution safely.

## Conversational Reminders (`/reminder_manage`)

For lightweight one-shot or recurring check-ins that belong to an existing conversation rather than a full multi-node DAG, use `/reminder_manage` right in `/chat`:

- *"Remind me tomorrow at 09:00 UTC to verify the staging migration."* (`remind_me`)
- *"List active reminders in this conversation."* (`reminder_list`)
- *"Cancel the weekly dependency check reminder."* (`reminder_cancel`)

When a reminder fires, the backend wakes the conversation's PA on schedule and delivers the result to both Web and Lark.
