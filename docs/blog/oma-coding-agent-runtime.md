---
title: "Inside oma: Building a Standalone Coding Agent CLI & TUI on Bun"
description: You do not need the full CrewDesk web console to try our agent runtime. Here is how oma works under the hood — from its single ChatModel contract and plain-object plugins to terminal Mermaid rendering.
date: 2026-12-01
tags: oma, Coding Agent, Bun, TUI, Open Source
image: screenshots/oma-tui-mermaid.png
---

# Inside oma: Building a Standalone Coding Agent CLI & TUI on Bun

While [CrewDesk](https://github.com/Chengchcc/crewdesk) is our multi-agent console, the execution engine doing the actual coding work every day is **`oma`** (`@chengchenccc/oh-my-agent`) — a standalone CLI and terminal UI built on Bun and TypeScript.

You can run `oma` directly in any local repository without starting a backend, database, or browser. It talks straight to your LLM provider and local files, and when you later want team orchestration, the exact same binary runs as CrewDesk's ACP worker runtime.

## Why Build Another Coding Agent Runtime?

We wanted an engine where every lifecycle invariant — approvals, context compaction, tool pruning, plugins, and deterministic testing — lives in a small, inspectable TypeScript codebase instead of an opaque black box.

Four design choices shaped `oma` from day one:

### 1. One Narrow LLM Contract (`ChatModel`)

The core agent loop in `apps/oh-my-agent/src/core` has zero dependency on any specific LLM SDK. Everything goes through a single streaming contract in `packages/message`:

```ts
ChatModel.stream(messages, opts?) -> AsyncIterable<AIMessageChunk>
```

Provider implementations (Anthropic Messages, OpenAI-compatible endpoints, DeepSeek, Groq, OpenRouter, and custom `models.yml` routes) live separately in `packages/ai`. The practical payoff shows up in testing: our entire loop, plugin, approval, and compaction test suite runs deterministically against `echoModel()` — a scripted test double — with zero live API calls.

### 2. Plugins Are Plain Objects, Not Class Hierarchies

Instead of a heavy extension framework, an `oma` plugin is a plain object `{ name, hooks?, tools?, meta? }` with explicit interception points:

- `beforeRun` / `afterRun` — session setup and teardown
- `beforeModel` / `afterModel` — message projection and telemetry
- `transformToolArgs` / `beforeTool` / `afterTool` — argument rewriting, policy blocking, and result shaping
- `beforeStop` / `afterStop` — vetoing premature exits (for example, keeping an agent going until its own checklist is done)

`validatePlugins()` catches name and tool collisions up front before the first token is ever requested.

### 3. Fail-Closed Approvals & Bounded Context

A coding agent that runs unattended needs hard guardrails:

- **Permission pipeline**: Any tool marked `ask` pauses the loop, emits an `approval_request`, and waits for an explicit decision. Timeouts always deny.
- **Two-stage progressive skills**: Instead of stuffing twenty skill manuals into the system prompt, `oma` exposes a lightweight index first and loads full `SKILL.md` instructions on demand via `skill_load`.
- **Compaction & tool pruning**: Long sessions prune bulky older tool outputs and summarize conversation history before hitting the context wall, keeping token spend predictable across multi-hour refactors.
- **MCP mount**: External Model Context Protocol servers attach cleanly alongside native `read`, `write`, `edit`, `bash`, `grep`, `glob`, and `eval` tools.

### 4. A Terminal UI Built for Real Reading

Most terminal agents treat stdout as a wall of raw markdown. In `oma`'s TUI, we spent real effort making long sessions scannable: structured tool-call panels, live streaming status, keyboard steering mid-run, and native **Mermaid diagram rendering right inside the terminal**.

![oma TUI rendering a Mermaid architecture diagram directly inside the terminal](../screenshots/oma-tui-mermaid.png)

![oma TUI live interactive coding session with structured tool panels](../screenshots/oma-tui-real.png)

## Try `oma` in 30 Seconds

If you already have Bun installed, you can try `oma` standalone right now without deploying the CrewDesk gateway:

```bash
bun add -g @chengchenccc/oh-my-agent@rc

# Interactive TUI in your current project
export ANTHROPIC_API_KEY=sk-ant-...
oma

# Or run a one-shot prompt from the command line
oma -p "Summarize the architecture of this repo in 5 bullets"
```

*(Prefer OpenAI, DeepSeek, Groq, or OpenRouter? Set the corresponding API key or point `~/.oma/models.yml` at any compatible endpoint — see the [Providers guide](../../docs/providers/).)*

And when you outgrow a single terminal tab and want a front-desk Super Agent coordinating isolated workers, run `oma gateway up` to launch the full CrewDesk console on the exact same runtime.
