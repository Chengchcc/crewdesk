---
title: Observability & Evals
description: Inspect run trace trees, token and cache usage, regression eval suites, and authority records under /system.
---

# Observability & Evals

> **Language:** **English** · [简体中文](./observability.zh-CN.md)

CrewDesk records structured execution telemetry for every Agent Run without polluting the canonical `conversation_ledger`.

## Observability Dashboard (`/system`)

![Observability Dashboard](../screenshots/observability.png)

Open **System → Observability** for live and historical visibility across your team:

- **Run List & Filters**: inspect all PA and Worker runs by status (`running`, `waiting`, `completed`, `failed`, `aborted`), agent, model, or time range.
- **Run Trace Tree (`/system/runs/<runId>`)**: drill into parent/child dispatches, step-by-step tool calls, latencies, error payloads, and delivery gate verdicts (`pass` / `fail`).
- **Token & Cache Accounting**: inspect `inputTokens`, `outputTokens`, `cacheReadTokens`, and `cacheWriteTokens`. Custom or unpriced models display `—` rather than misleading `$0.0000`.
- **Feedback Bar**: mark runs with pass/fail feedback to accumulate evaluation signal.

## Evaluation Suites (`/system/evals`)

![Functional Evals](../screenshots/evals.png)

Open **System → Evals** to benchmark and regression-test agents or workflows:

- Define reusable eval suites and test cases targeting specific agents or workflow definitions.
- Run suites whenever you change `SOUL.md`, update skills, or switch models/harnesses, and compare case-by-case verdicts side by side.

## Authority & Settings (`/system/authority`, `/system/settings`)

- **Authority (`/system/authority`)**: review active permission boundaries, escalated actions, and approval history across all teammates.
- **Settings (`/system/settings`)**: manage provider API keys (masked on read), default model configurations, and Web console login password rotation.
