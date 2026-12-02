---
title: Why Our Front-Desk Super Agent Has No Bash or File-Write Tools
description: Running several coding agents in parallel broke our attention long before it hit token limits. Here is why CrewDesk splits one Super Agent front desk from isolated workshop workers in code.
date: 2026-12-02
tags: Architecture, Super Agent, Attention Management, CrewDesk
image: screenshots/social-preview.png
---

# Why Our Front-Desk Super Agent Has No Bash or File-Write Tools

When I first started running three or four coding agents at once, I expected token cost or model quality to be the bottleneck. Neither was. What broke first was my own attention.

Four terminal tabs scrolling tool output, half-finished branches sitting in the same working tree, an agent quietly editing files after misunderstanding a one-line reply, and twenty minutes spent reconstructing what actually passed tests. Most multi-agent frameworks try to fix this by adding a smarter system prompt to one omnipotent loop. In practice, if the agent you chat with also holds `bash` and `write`, one stray turn still mutates your repository and dumps raw command noise back into your conversation.

In [CrewDesk](https://github.com/Chengchcc/crewdesk), we moved that boundary out of the prompt and into the tool registry.

## The Hard Split: Front Desk vs. Isolated Workshops

CrewDesk splits an AI engineering team into two roles enforced by code:

1. **One Front-Desk Super Agent (Personal Assistant / PA)** that owns your conversation, tracks real work as structured Requirements, picks the right specialist worker, answers routine worker questions from the shared Git Wiki, and only interrupts you when a decision is genuinely yours.
2. **Specialist Workers** (Coder, Reviewer, Researcher) that execute inside isolated child conversations and isolated git project copies.

The crucial rule is simple: **the front-desk PA physically has no `bash`, `read`, `write`, `edit`, or `eval` tools.**

It cannot peek at your repo directly or apply a "quick fix" on its own. If real repository work is needed, it has to create or reference a tracked Requirement and dispatch a worker. That single constraint changed the feel of working with agents more than any prompt engineering we ever tried:

- **Your main chat stays readable.** Tool logs, retry loops, and compiler errors stay inside the worker's child session instead of flooding your conversation.
- **No accidental mutations from casual chat.** Thinking out loud with the PA never risks a surprise `git checkout` or half-edited migration file.
- **Clear accountability.** Every diff comes from a scoped worker run tied to a branch (`agent/<runId>`) and a Requirement.

![CrewDesk Today inbox showing pending human decisions, active goals, and the PA + Worker team roster](../screenshots/today.png)

## How a Task Moves Without Babysitting

A typical request flows through five steps, all backed by one SQLite ledger and mirrored across the Web console and Lark/Feishu:

1. **Talk to the PA** — Say what you want in plain language (for example, hardening a webhook endpoint with atomic idempotency keys and getting a security audit).
2. **Track and dispatch** — The PA records the goal, constraints, and acceptance criteria in a Requirement, then dispatches a Coder into an isolated git copy.
3. **Absorb noise, escalate only real gates** — If the worker hits a question already answered in the Requirement or the Git Wiki, the PA answers it without pinging you. If the worker hits a genuinely ambiguous product call or a high-risk shell/file action, it surfaces a persistent Ask Q&A card or a **fail-closed approval card** (timeout equals deny).
4. **Two-Agent Delivery Gate** — Workers can only push `agent/<runId>` branches (pushing `main` or `master` is rejected by code). Until a second worker independently reviews the diff and verifies tests, the backend automatically stamps the delivery **Unverified**.
5. **Compound lessons in Git** — Decisions, root causes, and conventions are compiled into a shared Git-backed Wiki with source citations instead of disappearing into scrolled-away chat history.

![CrewDesk chat console showing an inline HTML delivery-gate report and verified second-agent sign-off](../screenshots/chat.png)

## One Ledger, Single Box, No Docker Sprawl

Early on, it was tempting to reach for Postgres, Redis, a queue broker, and a Docker Compose stack. We went the other direction: **one Bun runtime and one SQLite database** in WAL mode.

Web console views, Lark/Feishu interactive cards, the `oma` TUI, and in-browser worktree terminals all project from that same SQLite ledger. Code (`~/.oma/gateway/`) and state (`~/.oma/gateway-data/`) stay in separate directories so upgrades never touch your history.

For the execution rail underneath, CrewDesk talks to worker agents over a single stdio ACP child-process boundary. To be completely upfront about current maturity: **our built-in [`oma`](../oma-coding-agent-runtime/) runtime is what we battle-test daily in production**. The ACP adapters for Claude Code, `pi`, and `omp` are wired into the same boundary, though they are still experimental and have seen far less live mileage — real-world testing and PRs there are very welcome.

## Try It Locally in Two Commands

CrewDesk is MIT licensed and runs on a single machine:

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up
```

Then open `http://127.0.0.1:3001/login` using the password printed in your terminal. If you want to read the underlying runtime architecture next, see [Inside oma: Building a Standalone Coding Agent CLI & TUI on Bun](../oma-coding-agent-runtime/).
