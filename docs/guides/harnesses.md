---
title: Four Harnesses (ACP)
description: Mix oma, Claude Code, pi, and omp on the same engineering team behind CrewDesk's unified Agent Client Protocol (ACP) child-process rail.
---

# Four Harnesses (ACP)

> **Language:** **English** · [简体中文](./harnesses.zh-CN.md)

CrewDesk drives **four coding agent harnesses** behind a single stdio **Agent Client Protocol (ACP)** child-process boundary. Swapping a teammate's engine never changes your Web console, Lark bot, approval cards, or artifact pipeline.

![Multi-Harness Team](../screenshots/team.png)

## Supported Harnesses

| Harness | Key | Strengths & Role Fit |
|---|---|---|
| **`oma`** | `oma` | Built-in CLI/TUI & ACP runtime bundled with CrewDesk. Zero external binary setup; native todo, progressive skills, compaction, and standalone TUI. Ideal default for PA and general Workers. |
| **Claude Code** | `claude` | Anthropic's coding harness with deep repo refactoring ergonomics. Great for complex Backend/Frontend Coder teammates. |
| **`pi`** | `pi` | Lightweight, scriptable agent harness — ideal for independent second-opinion Reviewer workers clearing the Two-Agent Delivery Gate. |
| **`omp`** | `omp` | Rich multi-provider model catalog and deep research/tooling loop — great for Infra Researcher or specialized analysis teammates. |

## How One-Shot ACP Execution Works

1. **One Run = One Isolated Child Process**: Every Agent Run spawns a fresh child process over stdio ACP with a frozen snapshot of the teammate's config, tools, and Product MCP manifest.
2. **Native Session Continuity**: Cross-run context continuity uses each harness's native session reference (`session/new` / `session/load`), avoiding long-lived daemon drift while keeping multi-turn memory intact.
3. **Unified Surface Projection**: Whether a run executes on `oma`, `claude`, `pi`, or `omp`, streaming prose, thinking blocks, tool steps, Ask cards, and approval prompts project identically onto Web (`/ws/ahp`) and Lark.

## Assigning & Checking Harness Availability

- Open **Team & Projects → Members** (`/team`) to assign a harness and default model per teammate (or use `/member_manage` in chat).
- To use `claude`, `pi`, or `omp`, ensure its CLI binary is installed on `PATH` for the OS user running the CrewDesk backend. CrewDesk probes harness startability automatically and surfaces unavailable harnesses clearly in the Team and Model Picker views.
