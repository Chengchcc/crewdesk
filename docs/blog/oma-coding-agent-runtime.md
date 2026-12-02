---
title: "Inside oma: Security, Permissions, Compaction, and How It Compares to pi"
description: A deep look at CrewDesk's standalone Bun coding agent runtime (oma) — covering its OS sandbox, anti-injection permission classifier, pair-safe compaction pipeline, terminal Mermaid UI, and an honest comparison with Mario Zechner's pi.
date: 2026-11-29
tags: oma, Coding Agent, Security, Compaction, pi, Bun
image: screenshots/oma-tui-mermaid.png
---

# Inside oma: Security, Permissions, Compaction, and How It Compares to pi

While [CrewDesk](https://github.com/Chengchcc/crewdesk) is our multi-agent console, the runtime doing the actual coding work every day is **`oma`** (`@chengchenccc/oh-my-agent`) — a standalone CLI and TUI written on Bun and TypeScript.

You can run `oma` directly inside any local repository with zero backend, database, or browser. It talks straight to your LLM provider and workspace files, and when you later want team orchestration, the exact same binary runs behind CrewDesk's ACP boundary.

Below is how we engineered its core loop, security boundaries, and long-session compaction — plus an honest comparison with **`pi`** (`pi-coding-agent`), whose minimalist architecture we admire and learned a lot from.

## Core Design: One Narrow Contract & Plain-Object Plugins

The agent loop (`apps/oh-my-agent/src/core`) has zero dependency on any LLM vendor SDK. Everything flows through one streaming interface in `packages/message`:

```ts
ChatModel.stream(messages, opts?) -> AsyncIterable<AIMessageChunk>
```

Provider wire protocols (Anthropic Messages, OpenAI Completions/Responses, DeepSeek, Groq, OpenRouter, custom `models.yml`) live separately in `packages/ai`. Because the core loop knows nothing about HTTP or vendor SDKs, our entire test suite — approvals, plugins, compaction, overflow recovery, and tool pruning — runs deterministically in milliseconds against `echoModel()`, a scripted test double.

Extensions follow the same low-ceremony rule. An `oma` plugin is just a plain object `{ name, hooks?, tools?, meta? }` with explicit lifecycle hooks (`beforeRun`, `afterRun`, `beforeModel`, `afterModel`, `transformToolArgs`, `beforeTool`, `afterTool`, `beforeStop`, `afterStop`), checked upfront by `validatePlugins()` for name or tool collisions.

## Security & Permissions: Three Layers of Defense

Running a coding agent locally — and even more so as an autonomous worker — breaks down quickly if security is only a prompt instruction. `oma` stacks three concrete layers in code:

### 1. Declarative Rules + Fail-Closed `ask` Mode

Tools can be allowed, denied, or gated via `permissionMode: "ask"`, alongside explicit `deny_write_paths` and `deny_commands` policies. Any `ask`-gated action pauses the loop, emits an `approval_request` event (surfaced in the TUI, Web console, or Lark card), and waits. **If an approval times out or fails to resolve, it always denies.**

### 2. Anti-Injection LLM Permission Classifier (`permissionMode: "auto"`)

When running autonomously (`auto` mode), effect-escaping tools (`bash`, `eval`, `mcp__*`, plugin code tools) do not run blindly — they pass through `permission-classifier.ts`:

- **Prompt-injection isolation**: The classifier receives ONLY the pending tool call and the user's own messages — **never tool results**. Hostile text inside a README, log file, or scraped web page cannot argue its own case to the safety reviewer.
- **No silent tail truncation**: Oversized payloads (> 8,000 chars) are never silently clipped at the end (which would let padding hide a destructive command at the tail). Instead, `oma` sends head 4k + tail 4k with an explicit `[TRUNCATED ...]` marker and instructs the classifier to block unless the action is obviously benign read-only work.
- **Fail-closed**: Any malformed JSON, stream error, unknown classifier model, or timeout immediately blocks the tool call.

### 3. OS-Level Bash Sandboxing & Policy Protection

In `bash-sandbox.ts`, shell execution wraps spawns in **Linux Bubblewrap (`bwrap`)** or **macOS Seatbelt (`sandbox-exec`)** to enforce filesystem and network confinement at the OS kernel level.

Two subtle details we learned the hard way:

- **Host home masking + read-only config mounts**: On Linux, `bwrap` mounts `--tmpfs` over `/root`, `/home`, and `/tmp` *before* binding the workspace — keeping `~/.ssh`, `~/.oma`, and `~/.env` invisible — and re-binds `.mcp.json`, `.oma/plugins.json`, `.oma/settings.json`, and `.oma/settings.local.json` read-only even inside a writable workspace so a command can never tamper with its own MCP servers or weaken security rules.
- **Strict `/dev/tty` isolation**: Headless commands spawn with `detached: true` (portable `setsid`) and `stdin: "ignore"`, so tools like `ssh`/`scp` can never steal keystrokes or print password prompts over the TUI.

## Context Hygiene: Read-Side Pruning + Pair-Safe Compaction

Long coding sessions rarely die from a single giant message; they die slowly as dozens of `grep`, `cat`, and test outputs pile up until context overflows or KV cache hit rates collapse. `oma` handles this in two tiers:

### Tier 1: Read-Side Old Tool-Result Pruning (`tool-pruning.ts`)

Before resorting to full summarization, `oma` runs a non-destructive read-side pass walking backward from the newest message:

- Protects the most recent window of tool outputs (default **8,000 tokens**) so active work stays verbatim.
- Never prunes explicitly protected tools (loaded skills, plan files, config snapshots).
- Replaces stale bulky tool outputs — and drops stale attached images — with compact `[pruned: ...]` stubs while keeping `tool_use` / `tool_result` pairing intact and leaving stored session entries untouched.

### Tier 2: Pair-Safe Structured Compaction (`compaction.ts`)

When the branch genuinely approaches its token ceiling (accounting for fixed overhead like system prompts and tool schemas):

- **Never orphans a `tool_result`**: `adjustCutForToolPairs()` checks whether the cut point lands on a `tool` message and walks back before the originating `assistant(tool_use)` message so providers never reject the compacted history with broken tool-call IDs.
- **Deterministic state preservation**: Instead of relying purely on free-form LLM prose that forgets paths and flags, `compaction-prompt.ts` extracts and carries forward structured blocks for **file operations, executed commands, and Q&A decisions**.
- **Two-stage progressive skills**: Rather than bloating the initial system prompt with every skill manual, `oma` exposes a short skill index and loads full `SKILL.md` bodies on demand via `skill_load`.

## A Terminal UI Built for Long Sessions

Raw scrolling markdown gets exhausting fast during a two-hour refactor. In `oma`'s TUI, tool executions collapse into clean structured panels, mid-run steering lets you redirect the agent without killing context, and Mermaid architecture diagrams render natively right inside the terminal:

![oma TUI rendering a Mermaid architecture diagram directly inside the terminal](../screenshots/oma-tui-mermaid.png)

![oma TUI live interactive coding session with structured tool panels](../screenshots/oma-tui-real.png)

## How Does `oma` Compare to `pi` (`pi-coding-agent`)?

Mario Zechner's **`pi`** (`pi-mono` / `pi-coding-agent`) is one of the cleanest coding-agent architectures in the ecosystem. Its core philosophy — *"adapt Pi to your workflows, not the other way around"* — ships with just **4 core tools** (`read`, `write`, `edit`, `bash`), a tiny system prompt, a clean layered TypeScript monorepo, and live self-modifying TypeScript extensions (`/reload`).

`oma` shares a lot of that same DNA: clean layered TypeScript, multi-provider wire protocols in `packages/ai`, an inspectable loop with no magic black box, a retained-mode TUI, and a branching session tree. Where the two diverge is **what they optimize for**:

| Dimension | `pi` (`pi-coding-agent`) | `oma` (`@chengchenccc/oh-my-agent`) |
|---|---|---|
| **Primary Goal** | Ultra-minimal, hackable personal canvas for one developer | Security-hardened runtime that works standalone **and** as a supervised ACP worker in CrewDesk |
| **Default Toolset** | Intentionally minimal: **4 tools** (`read`, `write`, `edit`, `bash`); add more via extensions | Batteries-included: `read/write/edit/bash` + `grep`, `glob`, `ls-tree`, `read-image`, sandboxed `eval`, `web`, `browser`, `ask-question`, `todo`, `skill_load`, and built-in MCP mount |
| **Security & Sandboxing** | Minimal by default; trusts the developer's local shell (guards added via extensions) | Built-in fail-closed approvals, anti-injection LLM classifier (`auto` mode), Linux `bwrap` / macOS Seatbelt OS sandbox with read-only `.mcp.json`/`.oma/` policy protection |
| **Context & Compaction** | Compact base prompt + session-tree compaction | Read-side old tool-result pruning (protect window + protected tools) + pair-safe compaction preserving file ops / commands / Q&A blocks |
| **Extensibility** | Live self-modifying TypeScript extensions with `/reload` and shareable Pi packages | Plain-object lifecycle plugins (`beforeTool`, `afterTool`, `beforeStop`, `transformToolArgs`), two-stage `SKILL.md`, and first-class MCP servers |
| **Runtime** | Node.js / npm ecosystem | Bun-native (`Bun.spawn`, fast startup, built-in SQLite) + native terminal Mermaid rendering |

**Which one should you pick?**

- Pick **`pi`** if you want the lightest possible 4-tool personal terminal agent and love molding your own live TypeScript extensions on the fly.
- Pick **`oma`** if you want Bun speed, out-of-the-box OS sandboxing + fail-closed approvals + anti-injection auto-classification + MCP without assembling extensions yourself — or if you want a seamless path into CrewDesk's multi-agent console later.

## Try `oma` in 30 Seconds

You do not need to install the CrewDesk gateway to try `oma`:

```bash
bun add -g @chengchenccc/oh-my-agent@rc

# Interactive TUI in your current project
export ANTHROPIC_API_KEY=sk-ant-...
oma

# Or run a one-shot prompt from the CLI
oma -p "Summarize the architecture of this repo in 5 bullets"
```

*(Using OpenAI, DeepSeek, Groq, OpenRouter, or a custom endpoint? Set the matching env var or configure `~/.oma/models.yml` — see the [Providers guide](../../docs/providers/).)*

And whenever you outgrow one terminal tab and want a front-desk Super Agent orchestrating isolated workers, run `oma gateway up` to launch [CrewDesk](../super-agent-attention-firewall/) on the exact same runtime.
