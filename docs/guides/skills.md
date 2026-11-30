---
title: Skills & SOUL.md
description: Customize teammate personas with plain workspace files (SOUL.md, USER.md), understand two-stage progressive skills and role scoping, and install custom skill packs.
---

# Skills & `SOUL.md`

> **Language:** **English** · [简体中文](./skills.zh-CN.md)

CrewDesk follows **Workspace-as-Config**: every teammate's identity, habits, and skills live as plain files inside its workspace — readable, editable, and frozen once at the start of every Run.

## Agent Personas (`SOUL.md` & `USER.md`)

Each agent workspace holds plain Markdown context files:

- **`SOUL.md`**: defines the teammate's engineering role, judgment standards, tone, and non-negotiable rules (e.g. a Security Reviewer's checklist or a Backend Coder's testing discipline).
- **`USER.md`**: captures operator preferences and collaboration conventions.

Because these are ordinary files, you can edit them directly in the Team editor (`/team/<agentId>/edit`) or in your editor and version them alongside your workspace.

## Progressive Role-Scoped Skills

Builtin skills live under `skills/<name>/SKILL.md` and work identically across all four harnesses (`oma`, Claude Code, `pi`, `omp`):

1. **Role scoping (`roles: front` vs `roles: worker`)**: YAML frontmatter declares which roles can see a skill. The PA only receives control-plane skills (`/member_manage`, `/project_manage`, `/requirement_memory`, `/team_dispatch`, `/wiki_manage`, `/reminder_manage`, `/workflow_design`); Workers receive execution skills (`/worker_delivery`, `/agent_doctor`, `/agent_fanout`, `/workflow_design`).
2. **Two-stage progressive loading**: at prompt assembly, agents see only lightweight skill summaries. When invoked (via `/` or autonomously), the agent calls `skill_load` to pull the full `SKILL.md` instructions and references bundled scripts via `${SKILL_DIR}` — keeping baseline context lean.

## Installing Custom Skill Packs (`/team/skills`)

Open **Capabilities → Skills** (`/team/skills`) to extend your team:

- Import custom skill packs from a **Git repository URL** or a **ZIP archive**.
- Inspect each pack's `SKILL.md` entries and bundled resources.
- Attach or detach skill packs per teammate in **Team & Projects → Members** (`/team`).
