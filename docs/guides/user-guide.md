---
title: Documentation Overview
description: Complete CrewDesk documentation — start fast, explore every capability, configure harnesses and models, customize skills and MCP, and inspect security references.
---

# CrewDesk Documentation

> **Language:** **English** · [简体中文](./user-guide.zh-CN.md)

**CrewDesk** is a self-hosted AI engineering team console built on a single **Bun + SQLite** stack. One **Personal Assistant (PA)** guards your attention at the front desk while specialist **Workers** execute in isolated git copies across **four coding harnesses** (`oma`, Claude Code, `pi`, `omp`) — synced across Web, Lark/Feishu, and `oma` TUI.

> **New here?** Jump straight to [Quickstart](./quickstart.md) to launch CrewDesk locally in two minutes.

## Start

- **[Quickstart](./quickstart.md)** — Install the prebuilt `oma` CLI + Gateway bundle or run from source, sign in, and configure your first LLM provider.
- **[Today & Chat Console](./chat.md)** — Daily workflow in `/today` and `/chat`: collapsible reasoning traces, dispatch trees, inspector drawer, fork/undo, and regenerate.
- **[Slash Commands](./slash-commands.md)** — Built-in session commands (`/clear`, `/compact`, `/stop`, `/title`, `/export`, `/help`) and all 10 role-scoped slash skills.

## Capabilities

- **[PA + Worker Team Model](./team-model.md)** — Code-enforced boundary between the front desk and isolated workshops, `Propose ≠ Save`, `/agent_doctor`, and `/agent_fanout`.
- **[Requirements & Delivery Gate](./requirements.md)** — Track durable goals and acceptance criteria across sessions, and enforce independent verification via the Two-Agent Delivery Gate.
- **[Artifacts & Live Previews](./artifacts.md)** — Inline `artifacts://` chips, capped sandboxed HTML/SVG/image previews right inside chat, and the `/artifacts` Evidence Gallery.
- **[Git-Backed Wiki](./wiki.md)** — Source-cited Markdown knowledge base committed in git, CAS-safe patching, and periodic `/wiki_lint`.
- **[Projects & Coding Terminals](./coding.md)** — Register Git repositories, enforce `agent/<runId>` push-only branches, and attach interactive in-browser PTY terminals to live worktrees.

## Models & Harnesses

- **[Four Harnesses (ACP)](./harnesses.md)** — Mix `oma`, Claude Code, `pi`, and `omp` on the same team behind one unified Agent Client Protocol child-process boundary.
- **[Providers & `models.yml`](./providers.md)** — Configure built-in providers, custom OpenAI/Anthropic-compatible gateways, and per-turn model switching.

## Customization

- **[Skills & `SOUL.md`](./skills.md)** — Workspace-as-config personas, two-stage progressive skills, role scoping (`front` vs `worker`), and custom Git/ZIP skill packs.
- **[MCP Servers](./mcp.md)** — Per-Run Product MCP servers (`product-tools`, `agent-config`, `workflow`) and mounting external MCP tools per teammate.
- **[Workflows & Reminders](./workflows.md)** — Visual DAG orchestrator (`agent`, bubblewrap `script`, `human` nodes), JSON-Logic routing, cron triggers, and conversational `/reminder_manage`.

## Surfaces & CLI

- **[Lark / Feishu Bot](./lark.md)** — Real-time Web ↔ Lark ledger sync, bot setup wizard, and `open_id` sender allowlists.
- **[`oma` CLI, TUI & Gateway](./cli.md)** — Standalone terminal agent with native Mermaid rendering plus full `oma gateway` lifecycle management.

## Reference

- **[Approvals & Ask HITL](./approvals.md)** — Persistent Ask Q&A cards, fail-closed tool approvals, path fences (`deny_write_paths`), and command fences (`deny_commands`).
- **[Observability & Evals](./observability.md)** — Run trace trees, token/cache breakdowns, regression eval suites (`/system/evals`), and authority audits.
- **[Security, Env & Troubleshooting](./security-env.md)** — Single-operator threat model, environment variables, password rotation, and FAQ.
- **[Development Guide (ZH)](./development.md)** & **[Design Philosophy](../architecture/design-philosophy.md)** — Local contributor workflow and the 8 architectural principles.
