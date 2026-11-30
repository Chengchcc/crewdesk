---
title: Lark/Feishu Channels & oma CLI/TUI
description: Sync your CrewDesk team across Web, Lark/Feishu IM, and standalone oma CLI/TUI — plus complete oma gateway management commands.
---

# Lark/Feishu Channels & `oma` CLI/TUI

> **Language:** **English** · [简体中文](./channels-and-cli.zh-CN.md)

CrewDesk is designed around **one SQLite conversation ledger, multiple synchronized surfaces**. Start a task in Lark on your phone, approve a tool call or preview an HTML artifact in Web, and jump into `oma` in your terminal without losing context.

## Lark / Feishu Integration (`/channels`)

Open **System → Channels** to connect a Lark or Feishu custom app to your Personal Assistant.

### Setup Steps

1. Create a Lark/Feishu bot app in the Lark/Feishu Open Platform with Event Subscription (WebSocket / long connection) and message read/send permissions.
2. In **System → Channels**, select brand (**Feishu** or **Lark**), enter your `App ID` and `App Secret`, and toggle the channel on.
3. **Configure `allowed_senders` (Required for safety)**:
   - List the exact Lark `open_id`s permitted to talk to your PA.
   - Inbound messages from unlisted users and bot-authored messages are dropped automatically to prevent unauthorized commands or echo loops.
4. Once connected, messages sent in Lark project into the exact same Web conversation ledger — you can inspect artifacts, answer rich Ask cards, or open Coding worktree terminals from Web seamlessly.

## Standalone `oma` CLI & TUI

`oma` is CrewDesk's built-in coding harness and also works completely standalone against direct LLM APIs (no backend required).

![Oma TUI](../screenshots/oma-tui-mermaid.png)

### Interactive TUI & One-Shot Mode

```bash
# Start interactive TUI in the current repository
oma

# Run a one-shot non-interactive prompt
oma -p "Summarize docs/architecture/README.md in 3 bullets"
```

The interactive TUI includes a rich multi-line editor, collapsible tool-call cards, live streaming Markdown, and **native terminal Mermaid diagram rendering**.

### `oma gateway` Lifecycle Commands

When installed via the prebuilt bundle (`install.sh` or `@chengchenccc/oh-my-agent@rc`), `oma gateway` manages both the backend (`:3000`) and web console (`:3001`) cleanly:

| Command | Action |
|---|---|
| `oma gateway up` | Start backend + web in the foreground (prints login URL & password). |
| `oma gateway up -d` | Start backend + web in the background and return once health checks pass. |
| `oma gateway status` | Show installed version, backend/web health, and stored login password. |
| `oma gateway down` | Stop the background gateway processes cleanly. |
| `oma gateway passwd` | Rotate the Web console login password (`~/.oma/gateway-secrets.json`, `0600`). |
| `oma update` | Upgrade `oma` CLI and the prebuilt gateway bundle together (`--check` to inspect without changing files). |
| `oma gateway fetch` | Manually download the gateway bundle matching your installed CLI version (needed after `bun add -g` because Bun skips postinstall scripts). |

### Where Files Live

- **Program bundle**: `~/.oma/gateway/` (replaced atomically on `oma update`)
- **Persistent state**: `~/.oma/gateway-data/` (SQLite database, artifacts, workspaces — preserved across upgrades)
- **Model configuration**: `~/.oma/models.yml` (custom providers, base URLs, and model overrides)
- **Login secrets**: `~/.oma/gateway-secrets.json` (mode `0600`)
