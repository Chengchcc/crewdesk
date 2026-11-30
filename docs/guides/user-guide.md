---
title: Documentation Overview
description: Complete CrewDesk documentation — built around Attention Management and an AI-Native Engineering Loop on a single Bun + SQLite stack.
---

# CrewDesk Documentation

> **Language:** **English** · [简体中文](./user-guide.zh-CN.md)

**CrewDesk** is a self-hosted **AI-native engineering team console** designed around **human attention management** on a single **Bun + SQLite** stack.

Scaling from one coding agent to a multi-agent team breaks human attention long before it hits token limits. CrewDesk organizes the entire product around two pillars:

| Pillar | What It Solves | Key Capabilities |
|---|---|---|
| **Attention Management** | Protects you from terminal sprawl, worker back-and-forth, and raw log scanning so you spend energy only on irreducible decisions. | [PA Front Desk & `/today`](./chat.md), persistent [Ask Q&A & Fail-Closed Approvals](./approvals.md), [Two-Agent Delivery Gate](./requirements.md), `Propose ≠ Save`, and zero-log [AI Health Brief](./observability.md). |
| **AI-Native Engineering Loop** | Turns every chat turn, failure, and delivery into an addressable, replayable, self-improving engineering loop. | [4 Harnesses over ACP](./harnesses.md), 7 `@ Cite` [Domain URIs & Live HTML Previews](./artifacts.md), [Rewind/Replay Knob-Tuning](./chat.md), [Functional Evals & Auto-Tune Regression Gate](./observability.md), and [Git Wiki](./wiki.md). |

> **New here?** Jump straight to [Quickstart](./quickstart.md) to launch CrewDesk locally in two minutes.

## Start

- **[Quickstart](./quickstart.md)** — Install the prebuilt `oma` CLI + Gateway bundle or run from source, sign in, and configure your first LLM provider.
- **[Today & Chat Console](./chat.md)** — Attention-first `/today` inbox, `/chat` with collapsible `ReasoningTrace`, `@ Cite` unified resource picker, image attachments, **Rewind & Replay knob-tuning**, and one-click feedback into evals.
- **[Slash Commands](./slash-commands.md)** — Built-in session commands (`/clear`, `/compact`, `/stop`, `/title`, `/export`, `/help`) and all 11 role-scoped slash skills over Product MCP.

## Capabilities

- **[PA + Worker Team Model](./team-model.md)** — Attention management enforced in code: PA attention firewall, escalation ladder, `Propose ≠ Save` + Proposal Eval Regression Gate, `/agent_doctor`, and `/agent_fanout`.
- **[Requirements & Delivery Gate](./requirements.md)** — Track durable goals and acceptance criteria across sessions, and enforce independent verification via the Two-Agent Delivery Gate.
- **[Artifacts & Live Previews](./artifacts.md)** — 7 unified domain resource URIs (`artifacts://`, `requirements://`, `wiki://`, `workflows://`, `projects://`, `chats://`, `agents://`), inline chips, sandboxed HTML/SVG previews in chat, and the `/artifacts` Evidence Gallery.
- **[Git-Backed Wiki](./wiki.md)** — Source-cited Markdown knowledge base committed in git, CAS-safe patching, periodic `/wiki_lint`, and the knowledge flywheel that lets the PA answer worker blockers without interrupting you.
- **[Projects & Coding Terminals](./coding.md)** — Register Git repositories, enforce `agent/<runId>` push-only branches, and attach interactive in-browser PTY terminals to live worktrees.

## Models & Harnesses

- **[Four Harnesses (ACP)](./harnesses.md)** — Mix `oma`, Claude Code, `pi`, and `omp` on the same team behind one unified Agent Client Protocol child-process boundary.
- **[Providers & `models.yml`](./providers.md)** — Configure built-in providers, custom OpenAI/Anthropic-compatible gateways, vision-model warnings with one-click switch, and per-turn model overrides.

## Customization

- **[Skills & `SOUL.md`](./skills.md)** — Workspace-as-config personas, two-stage progressive skills, role scoping (`front` vs `worker`), and custom Git/ZIP skill packs.
- **[MCP Servers](./mcp.md)** — Per-Run Product MCP servers (`product-tools`, `agent-config`, `workflow`) and mounting external MCP tools per teammate.
- **[Workflows & Reminders](./workflows.md)** — Visual DAG orchestrator (`agent`, bubblewrap `script`, `human` nodes), JSON-Logic routing, cron triggers, and conversational `/reminder_manage`.

## Surfaces & CLI

- **[Lark / Feishu Bot](./lark.md)** — Real-time Web ↔ Lark ledger sync, bot setup wizard, slash commands, and `open_id` sender allowlists.
- **[`oma` CLI, TUI & Gateway](./cli.md)** — Standalone terminal agent with native Mermaid rendering plus full `oma gateway` lifecycle management.

## Reference

- **[Approvals & Ask HITL](./approvals.md)** — Persistent Ask Q&A cards, fail-closed tool approvals, path fences (`deny_write_paths`), and command fences (`deny_commands`).
- **[Observability & Evals](./observability.md)** — Zero-log **AI Health Brief**, one-click `run_diagnose`, **Functional Evals** with tool sandboxing & `mockAnswers`, Experiment Pass-Rate Trends, **Auto-Tune Proposals**, and Proposal Eval Regression Gates.
- **[Security, Env & Troubleshooting](./security-env.md)** — Single-operator threat model, environment variables, password rotation, and FAQ.
- **[Development Guide (ZH)](./development.md)** & **[Design Philosophy](../architecture/design-philosophy.md)** — Local contributor workflow and the 8 architectural principles.
