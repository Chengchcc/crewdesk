---
title: Slash Commands
description: Complete reference for built-in session slash commands (/clear, /compact, /stop, /title, /export, /help), all 11 role-scoped slash skills, and PA AI-native eval/ops tools.
---

# Slash Commands

> **Language:** **English** · [简体中文](./slash-commands.zh-CN.md)

Type `/` at the start of the composer or click **/ Commands** to open the command palette. CrewDesk combines **client-side session commands** with **11 role-scoped progressive skills** backed by per-Run Product MCP servers.

## Built-In Session Commands

These commands execute directly against the active conversation without spending an LLM turn (unless compacting):

| Command | Arguments | What It Does |
|---|---|---|
| `/clear` | none | Clears the agent's working session memory while keeping the visible chat transcript intact. |
| `/compact` | none | Summarizes older conversation turns to compress context window usage on long threads. |
| `/stop` | none | Aborts the currently running agent turn (when idle, displays a local error toast without hitting the API). |
| `/title <title>` | required | Updates the conversation title immediately in both the top bar and the sidebar list. |
| `/export` | none | Exports the full conversation transcript as a downloadable `.md` file. |
| `/help` | none | Displays a summary toast of all built-in commands. |

## Role-Scoped Slash Skills (11 Built-In)

Builtin skills live under `skills/` and declare `roles: front` (PA) or `roles: worker` in `SKILL.md` frontmatter. The palette only lists skills authorized for the current conversation's agent role.

### PA Control-Plane Skills (`roles: front`)

| Slash Skill | Product MCP Tools Invoked | Typical Use |
|---|---|---|
| `/member_manage` | `team_list`, `agent_read`, `agent_write`, `agent_create`, `model_list` | Inspect roster and propose creating/updating a teammate's harness, model, role, or write-path policy. |
| `/project_manage` | `project_list`, `project_detail`, `project_propose`, `project_attach` | Register/edit Git projects and propose binding repos to workers. |
| `/requirement_memory` | `requirement_track`, `requirement_query` | Create, update, and recall tracked Requirements across conversations. |
| `/team_dispatch` | `dispatch`, `steer_worker`, `cancel_worker`, `answer_worker_request`, `ask_question`, `resource_read`, `artifact_*`, `history_*` | Break down multi-step plans, dispatch or steer live workers, answer worker blockers from Wiki, and inspect artifacts & domain URIs. |
| `/wiki_manage` | `wiki_query`, `wiki_read`, `wiki_create`, `wiki_patch`, `wiki_lint`, `wiki_source_add` | Search, cite sources, CAS-patch pages, and lint the shared Git Wiki. |
| `/reminder_manage` | `remind_me`, `reminder_list`, `reminder_cancel` | Schedule, inspect, or cancel one-shot and recurring UTC cron reminders. |
| `/workflow_design` | `workflow_read`, `workflow_save`, `workflow_run` | Draft and schema-validate `*.workflow.json` DAGs directly into the visual editor (available to both PA and Worker). |
| `/skills_about` | `skill_load`, `${SKILL_DIR}` index | Inspect how two-stage progressive skill discovery and bundled script loading work (available to both PA and Worker). |

> **AI-Native Eval & Ops Tools**: In addition to slash skills, the PA can directly invoke `run_diagnose`, `eval_list`, `eval_inspect`, `eval_run`, `eval_diff`, `eval_case_add`, and `eval_auto_tune` whenever you ask it to diagnose an anomaly or tune an agent (see [Observability, Evals & Auto-Tune](./observability.md)).

### Worker Execution Skills (`roles: worker`)

| Slash Skill | Tools / Capabilities | Typical Use |
|---|---|---|
| `/worker_delivery` | `report`, `handback`, `project_push`, `artifact_upload`, `todo_write` | Report progress with verification evidence, hand back out-of-scope tasks, push `agent/<runId>`, and upload artifacts. |
| `/agent_doctor` | Workspace memory + canonical ledger diff | Diagnose another teammate's context drift and propose targeted fixes without editing its memory. |
| `/agent_fanout` | `task` (up to 64 items / 8 concurrent), `workflow_run` | Run parallel subagent audits, migrations, multi-source research, or fix-until-pass orchestration scripts. |

See [Skills & `SOUL.md`](./skills.md) for how progressive two-stage loading works and how to install custom skill packs.
