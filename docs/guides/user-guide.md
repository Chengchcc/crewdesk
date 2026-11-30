---
title: Getting Started & Feature Guides
description: Install CrewDesk in two minutes, configure your model providers, and explore detailed feature-by-feature guides for your self-hosted AI engineering team.
---

# Getting Started with CrewDesk

> **Language:** **English** · [简体中文](./user-guide.zh-CN.md)

**CrewDesk** turns isolated coding agents (`oma`, Claude Code, `pi`, `omp`) into a coordinated, auditable AI engineering team running on a single **Bun + SQLite** stack — with zero external database or queue infrastructure.

## 1. Install & First Launch

### Option A — Prebuilt CLI + Gateway (Recommended)

Install `oma` together with the prebuilt backend + web bundle (requires `tar` and `zstd`; Bun is installed automatically if missing):

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up        # foreground; use `oma gateway up -d` for background
```

1. Open `http://127.0.0.1:3001/login`.
2. Sign in with the password printed in your terminal (stored with `0600` permissions in `~/.oma/gateway-secrets.json`).
3. Run `oma gateway status` anytime to inspect health or view the password, and `oma update` to upgrade code without touching your `~/.oma/gateway-data/` state.

### Option B — Run from Source

For local development or source customization, see the [Development Guide](./development.md) or run:

```bash
git clone https://github.com/Chengchcc/crewdesk.git
cd crewdesk
bun install
export ANTHROPIC_API_KEY=sk-ant-...
bun run dev
```

## 2. Configure Your First Model Provider

1. Open **System → Settings** (`/system/settings`) and enter at least one provider API key (**Anthropic**, **OpenAI**, **DeepSeek**, **Groq**, or **OpenRouter**). All keys stay server-side and are masked on every HTTP read.
2. For custom OpenAI/Anthropic-compatible gateways or model overrides, edit `~/.oma/models.yml`.

## 3. Feature-by-Feature Guides

Explore each CrewDesk feature in detail:

| Feature Guide | Routes | What You Will Learn |
|---|---|---|
| **[Chat Console, HITL & Artifacts](./chat-and-artifacts.md)** | `/today`, `/chat`, `/artifacts` | Today Inbox, slash commands, per-turn model switching, persistent Ask Q&A cards, fail-closed approvals, inline chips, and live sandboxed HTML/SVG previews. |
| **[Team, Projects, Skills & Coding](./team-and-coding.md)** | `/team`, `/team/projects`, `/team/skills`, `/team/mcp`, `/coding` | Mixing `oma`, Claude Code, `pi`, and `omp` on one team, `SOUL.md` personas, `Propose ≠ Save`, isolated `agent/<runId>` branches, in-browser PTY terminals, `/agent_doctor`, and `/agent_fanout`. |
| **[Requirements, Delivery Gate & Git Wiki](./requirements-and-wiki.md)** | `/requirements`, `/wiki` | Tracking durable goals & acceptance criteria, how the Two-Agent Delivery Gate prevents unverified code merges, and compounding lessons in the Git-backed Wiki. |
| **[Agentic Workflows & Reminders](./workflows-and-reminders.md)** | `/workflows` | Visual DAG orchestration (`agent`, sandboxed `script`, `human` nodes), JSON-Logic routing, cron triggers, `/workflow_design` side-panel drafting, and `/reminder_manage`. |
| **[Lark/Feishu Channels & `oma` CLI/TUI](./channels-and-cli.md)** | `/channels` | Real-time Web ↔ Lark sync with `open_id` allowlists, standalone `oma` TUI with native Mermaid rendering, and full `oma gateway` lifecycle commands. |
| **[Observability, Evals & Security](./observability-and-security.md)** | `/system`, `/system/evals`, `/system/authority`, `/system/settings` | Run trace trees, token & cache breakdown, regression eval suites, single-operator security boundaries, and troubleshooting FAQ. |

## 4. Recommended First 10 Minutes

1. **Register a Git repository** in **Team & Projects → Projects** (or ask your PA via `/project_manage`) and bind it to your Coder worker.
2. **Send a real goal in `/chat`** — e.g. ask your PA to investigate a module and draft a plan before touching code.
3. **Inspect the result**: expand the collapsed tool trace, click inline Requirement/Artifact chips to open the right Inspector drawer, and try `/help` or the **Model** switcher in the composer.
4. **Explore architecture internals**: read [System Overview](../architecture/system-overview.md) and [Design Philosophy](../architecture/design-philosophy.md) when you want to see how the ledger, ACP rail, and single-truth invariants fit together.
