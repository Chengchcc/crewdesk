---
title: Git-Backed Wiki
description: Build compounding institutional memory in /wiki with plain Markdown pages committed to git, raw source citations, CAS-safe patching, and automated wiki_lint.
---

# Git-Backed Wiki

> **Language:** **English** · [简体中文](./wiki.zh-CN.md)

CrewDesk stores durable team knowledge in a product-level **Git-backed Wiki** (`/wiki`) instead of trapping lessons inside ephemeral chat logs or opaque vector stores.

![Git Wiki](../screenshots/wiki.png)

## Design Principles

- **Plain Markdown in Git**: every page is a normal `.md` file committed to git — readable, diffable, and editable by both humans and agents.
- **Source Citations (`raw/`)**: ingested reference docs, incident timelines, and investigation artifacts live under `raw/` alongside compiled topic pages so every architectural claim traces back to evidence.
- **CAS-Safe Patching**: `wiki_patch` checks version hashes before writing so concurrent agents never silently overwrite each other's updates.
- **Automated Health Checks (`wiki_lint`)**: scans for broken links, stale entries, and formatting drift.

## Operating the Wiki via `/wiki_manage`

Invoke `/wiki_manage` in chat with your PA to access six Product MCP tools:

| Tool | What It Does |
|---|---|
| `wiki_query` | Search compiled topic pages by keyword/topic before dispatching a worker. |
| `wiki_read` | Read a full Wiki page by path. |
| `wiki_source_add` | Ingest a raw reference document or citation into `raw/`. |
| `wiki_create` | Author a new topic page citing raw sources. |
| `wiki_patch` | Safely update an existing page with compare-and-swap version protection. |
| `wiki_lint` | Run structural health checks across the Wiki repository. |

## Practical Team Habit

1. **Before dispatching**: the PA checks `wiki_query` so Workers receive hard-won repo quirks and conventions in their initial brief.
2. **After closing a tough bug or design**: tell the PA *"`/wiki_manage` — record the root cause and fix pattern with citations to our investigation artifact."*
3. **Weekly hygiene**: pair `/wiki_manage` with a recurring [Agentic Workflow](./workflows.md) or `/reminder_manage` cron job to run `wiki_lint` automatically.
