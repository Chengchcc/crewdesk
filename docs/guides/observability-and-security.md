---
title: Observability, Evals & Security
description: Monitor agent runs, token spend, and regression eval suites in /system, understand CrewDesk's single-operator security boundaries, and troubleshoot common issues.
---

# Observability, Evals & Security

> **Language:** **English** · [简体中文](./observability-and-security.zh-CN.md)

Every Agent Run in CrewDesk is recorded as structured, auditable telemetry — without leaking internal telemetry plumbing into your chat ledger.

## System Observability (`/system`)

Open **System → Observability** to monitor what your team is doing and what it costs:

- **Run Explorer & Trace Tree** (`/system/runs/<runId>`): inspect every parent/child dispatch tree, harness & model used, step-by-step tool durations, errors, and delivery gate verdict (`pass` / `fail`).
- **Token & Cache Breakdown**: view input, output, cache-read, and cache-write tokens per run and across time ranges; unpriced custom models display `—` cleanly rather than misleading `$0.0000`.
- **Run Feedback**: record pass/fail feedback on settled runs to build regression signal.

## Evaluation Suites (`/system/evals`)

Open **System → Evals** to track quality systematically when changing prompts, models, or harnesses:

- Create and version evaluation suites targeting specific agents or workflows.
- Run suites and compare case-by-case pass/fail verdicts across model switches (e.g., comparing `oma` + DeepSeek vs Claude Code on the same benchmark tasks).

## Authority & Settings (`/system/authority`, `/system/settings`)

- **Authority** (`/system/authority`): review high-level permission boundaries, active policies, and escalated actions across the team.
- **Settings** (`/system/settings`): configure LLM provider keys, default models, login password rotation, and workspace preferences.

## Security Model (Single-Operator Self-Hosted)

CrewDesk is designed explicitly for a **single-operator, local/self-hosted** threat model. There is **no multi-tenant isolation** — do not expose it directly to the public internet as a shared multi-user service.

Key runtime boundaries enforced in code (see [Security Model](../architecture/security-model.md) for the full specification):

1. **Localhost binding**: backend (`:3000`) and web (`:3001`) bind to `127.0.0.1` by default.
2. **Worker repo & path isolation**: workers execute in isolated git copies; `project_push` only pushes `agent/<runId>` branches (pushing `main`/`master` is rejected); `deny_write_paths`, `allow_write_paths`, and `deny_commands` guard filesystem and shell access.
3. **Sandboxed workflow scripts**: disabled by default (`WORKFLOW_SCRIPTS_ENABLED=1` required); runs inside `bubblewrap` / `sandbox-exec` with no network, isolated PID namespace, and no read access to `dataDir` or `.env`.
4. **Fail-closed HITL**: approvals and user questions persist in `pending_action`; timeouts default to deny.
5. **Server-side secret masking**: provider API keys and MCP auth headers stay on the backend and are masked on every HTTP read.
6. **Provider config isolation**: spawned subprocesses read model config strictly from `$OMA_HOME/models.yml`, preventing an agent-writable workspace from hijacking provider `baseUrl` or API keys on subsequent runs.
7. **HTML artifact sandboxing**: HTML previews render inside `<iframe sandbox="allow-scripts">` (no `allow-same-origin`), isolating untrusted scripts from the console origin and session cookies.

## Troubleshooting & FAQ

### Forgot the Web Login Password

- **Prebuilt gateway**: run `oma gateway status` to display it, or `oma gateway passwd` to set a new one.
- **Source install**: check `MOCK_PASSWORD` in `apps/web/.env`, or run `bash scripts/reset-login-password.sh` and restart the backend.

### Backend Health Check

```bash
curl -s http://127.0.0.1:3000/health
# Expected: {"status":"ok"}
```

### Harness Shows as Unavailable in Team / Model Picker

Make sure the underlying CLI binary (`claude`, `pi`, `omp`) is installed and on `PATH` for the user running the backend service, and that its API key is configured in **Settings** or `~/.oma/models.yml`. `oma` is bundled directly with CrewDesk and requires no separate binary install.

### Dev Database Schema Mismatch After Pulling Latest Source

Local dev migrations target fresh-boot paths. If a schema change breaks an old local dev database during source development, stop the services, remove `apps/backend/.backend-data/`, and restart `bun run dev`.
