---
title: Team, Projects, Skills & Coding
description: Configure a multi-harness AI engineering team (oma, Claude Code, pi, omp), manage skills and MCP servers, bind Git repos safely, and use in-browser worktree terminals.
---

# Team, Projects, Skills & Coding

> **Language:** **English** · [简体中文](./team-and-coding.zh-CN.md)

CrewDesk lets you compose a specialized engineering team where each teammate has its own harness, model, persona, skills, MCP servers, and write-path guardrails — while sharing one console and one conversation ledger.

## Managing Your Team (`/team`)

Open **Team & Projects → Members** to inspect, add, or edit team members.

![Multi-Harness Team](../screenshots/team.png)

### Four Harnesses on One ACP Rail

Assign the best coding engine to each role without changing your Web console, Lark bot, or approval pipeline:

| Harness | Best suited for | Notes |
|---|---|---|
| **`oma`** | Built-in default runtime for PA & workers | Ships with CrewDesk; supports native todo, progressive skills, compaction, and standalone TUI. |
| **Claude Code** | Deep repo refactoring & coding tasks | Runs behind the unified ACP child-process boundary with native session continuity. |
| **`pi`** | Independent code review & alternative model stacks | Great second-opinion reviewer for the Two-Agent Delivery Gate. |
| **`omp`** | Research, multi-provider catalog & specialized loops | Unified under the same ACP rail and approval gates. |

### Roles & Workspace-as-Config

- **Front Desk (`front` / PA)**: manages your attention, plans, tracks Requirements, dispatches workers, and operates Product MCP control-plane skills. Physically stripped of shell/file execution tools.
- **Specialist Worker (`worker`)**: executes in isolated child conversations and isolated git project copies.
- **Plain-file configuration**: each member's persona (`SOUL.md`, `USER.md`), memory, skills, and config live as readable files inside its workspace and freeze once at the start of every Run.

### Per-Agent Guardrails

Every worker supports fine-grained execution boundaries:

- **Permission mode**: `ask` (require approval), `auto` (execute within policy), or `deny`.
- **Path fences**: `allow_write_paths` and `deny_write_paths` restrict where file edits may land.
- **Command fences**: `deny_commands` blocks dangerous shell commands before execution.

## Propose ≠ Save (Control Plane via Chat)

Every configuration editor (**Members**, **Projects**, **Workflows**) includes a live **PA side-panel**. You can describe changes in natural language using slash skills:

- `/member_manage`: *"Add a Security Reviewer worker on `pi` with read-only access to the backend repo and a focus on auth & SQL injection."*
- `/project_manage`: *"Register `/srv/repos/payments-api` and bind it to Backend Coder."*

Instead of mutating live config behind your back, the PA returns a structured **Proposal Card** showing every changed field:

1. Click **Adopt to form** to populate the editor fields.
2. Inspect the diff and adjust any setting manually.
3. Click **Save** to persist the change.

## Skills & External MCP Servers

### Skill Packs (`/team/skills`)

- **Role-scoped builtin skills** in `skills/` declare `roles: front` or `roles: worker` in `SKILL.md` frontmatter, so the PA and workers only see skills they are authorized to run.
- **Two-stage progressive loading**: agents see lightweight skill headers up front and load full instructions + bundled `${SKILL_DIR}` resources on demand via `skill_load`, keeping prompts lean.
- **Custom packs**: install additional skill packs from Git repositories or ZIP archives and attach them per teammate.

### External MCP Servers (`/team/mcp`)

- Mount external MCP servers (databases, issue trackers, docs, internal tools) once in `/team/mcp` and toggle them per teammate in the member editor.
- All MCP auth headers and secrets stay server-side and are masked on every HTTP read.

## Git Projects & Isolated Workspaces (`/team/projects`)

Register local or remote Git repositories in **Team & Projects → Projects** and bind them to workers:

1. When the PA dispatches a task tied to a Requirement and project, CrewDesk materializes an **isolated git copy / worktree** owned by that Requirement so concurrent workers never collide on the same working tree.
2. When a worker finishes, `project_push` is restricted strictly to `agent/<runId>` branches — pushing to `main` or `master` is rejected in code.
3. Review the branch diff (or have a Reviewer worker verify it), then merge on your terms.

## In-Browser Coding Terminals (`/coding`)

Open **Work → Coding** to step directly into any active agent worktree from your browser:

- Full interactive PTY terminal over `/ws/coding/:id`.
- Inspect live git status, run tests manually, or intervene directly in the exact worktree your worker is editing without SSH-ing around to find temp paths.

## Advanced Worker Skills: Doctor & Fan-Out

- **`/agent_doctor`**: ask a worker to audit another teammate that seems stuck or drifting — it compares the teammate's workspace memory against canonical ledger facts and proposes targeted fixes without mutating the target's files.
- **`/agent_fanout`**: fan out parallel subagent batches (`task`, up to 64 items / 8 concurrent) or sandboxed orchestration scripts (`workflow_run`) for large codebase audits, migrations, and multi-source research.
