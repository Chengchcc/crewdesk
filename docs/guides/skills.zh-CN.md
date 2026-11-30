---
title: 技能包与 SOUL.md
description: 用工作区纯文件（SOUL.md / USER.md）定制成员人设，理解按角色分流的两段式渐进技能，并安装自定义 Git/ZIP 技能包。
---

# 技能包与 `SOUL.md`

> **语言：** [English](./skills.md) · **简体中文**

CrewDesk 坚持 **工作区即配置（Workspace-as-Config）**：每个成员的人设、协作偏好与技能都以普通文件存在其工作区中，每次 Run 开始时冻结快照。

## 成员人设（`SOUL.md` 与 `USER.md`）

每个成员工作区包含纯 Markdown 上下文文件：

- **`SOUL.md`**：定义该成员的岗位职责、工程判据、沟通风格与红线（例如安全评审员的审计清单、后端开发的测试纪律）。
- **`USER.md`**：沉淀操作员的个人偏好与协作约定。

你可以直接在成员编辑页（`/team/<agentId>/edit`）或本地编辑器修改，清晰可追踪。

## 按角色分流的渐进式技能

内置技能位于 `skills/<name>/SKILL.md`，在 `oma`、Claude Code、`pi`、`omp` 四个引擎上一致生效：

1. **角色分流（`roles: front` / `roles: worker`）**：`SKILL.md` frontmatter 声明适用角色——PA 仅可见控制面技能（`/member_manage`、`/project_manage`、`/requirement_memory`、`/team_dispatch`、`/wiki_manage`、`/reminder_manage`、`/workflow_design`），Worker 仅可见执行交付技能（`/worker_delivery`、`/agent_doctor`、`/agent_fanout`、`/workflow_design`）。
2. **两段式渐进加载**：开场只注入轻量技能目录；用户敲 `/` 点名或模型按需触发时，才通过 `skill_load` 加载完整正文与 `${SKILL_DIR}` 附带脚本，大幅节省基础上下文 Token。

## 安装自定义技能包（`/team/skills`）

进入 **Capabilities → Skills**（`/team/skills`）扩展团队能力：

- 支持从 **Git 仓库地址** 或 **ZIP 压缩包** 导入自定义技能包；
- 可在线预览每个技能包的 `SKILL.md` 与附带资源；
- 在 **Team & Projects → Members**（`/team`）按成员独立勾选启用。
