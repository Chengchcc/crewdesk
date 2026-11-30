---
title: PA + Worker Team Model
description: How CrewDesk separates the Personal Assistant front desk from isolated specialist Workers in code, enforces Propose ≠ Save, and supports Doctor and Fan-Out skills.
---

# PA + Worker Team Model

> **Language:** **English** · [简体中文](./team-model.zh-CN.md)

Most coding agents pack chat, planning, shell execution, and git writes into one omnipotent loop — one misunderstanding silently mutates your repository or buries your conversation in tool logs. **CrewDesk** splits the team in code (not just system prompts) into three hard-bounded roles.

![Multi-Harness Team](../screenshots/team.png)

## Roles & Code-Enforced Boundaries

| Role | What It Owns | Hard Boundary (Enforced in Code) |
|---|---|---|
| **You (Operator)** | Team roster, permissions, irreversible approvals, final merge & acceptance. | Agents can propose new configs, projects, or workflows — nothing is saved or merged without your explicit confirmation. |
| **Personal Assistant (PA / Front Desk)** | Your attention and main chat: clarifies intent, creates tracked Requirements, dispatches workers, answers worker blockers from Wiki, compiles knowledge. | **Physically has zero execution tools** (`bash`, `read`, `write`, `edit`, `eval`, browser). It cannot silently inspect or modify repositories — any repo work must be dispatched. |
| **Specialist Workers** (Coder, Reviewer, Researcher, …) | Deep execution inside isolated child sessions and isolated git copies using any harness (`oma`, Claude Code, `pi`, `omp`). | Cannot interrupt you uninvited; `project_push` only pushes `agent/<runId>` branches (pushing `main`/`master` is rejected); `deny_write_paths` & `deny_commands` prevent escape. |

## End-to-End Request Lifecycle

1. **Clarify & Track**: You state a goal in Web or Lark; the PA turns real multi-step goals into tracked [Requirements](./requirements.md).
2. **Scoped Dispatch**: The PA uses `/team_dispatch` (`dispatch`) to spawn the right worker into an isolated child conversation and git worktree.
3. **Mid-Flight Steering & Escalation**: The PA can `steer_worker` or `cancel_worker` live. When a worker asks a clarifying question, the PA answers from context/Wiki (`answer_worker_request`) or escalates to you as a persistent [Ask Q&A card](./approvals.md).
4. **Independent Verification**: Deliveries remain stamped **Unverified** until a second independent worker reviews the branch (see [Two-Agent Delivery Gate](./requirements.md)).
5. **Compounding Memory**: Key decisions and root causes are committed to the [Git Wiki](./wiki.md).

## Propose ≠ Save (Control Plane via Chat)

Resource editors (**Team**, **Projects**, **Workflows**) embed a live PA side-panel. Calling `/member_manage`, `/project_manage`, or `/workflow_design` never silently mutates saved configuration — it emits a field-by-field **Proposal Card**:

1. Click **Adopt to form** to populate the editor fields.
2. Inspect every diff line and adjust manually if needed.
3. Click **Save** to persist.

## Advanced Coordination Skills

- **`/agent_doctor`**: dispatch a worker to audit another teammate that seems stuck or drifting — it compares the teammate's workspace memory against canonical ledger facts and proposes targeted fixes without mutating the target's files.
- **`/agent_fanout`**: fan out parallel subagent batches (`task`, up to 64 items / 8 concurrent) or sandboxed orchestration scripts (`workflow_run`) for large codebase audits, migrations, and multi-source research.
