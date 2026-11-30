---
title: 项目绑定与 Coding 终端
description: 在 /team/projects 安全登记并授权 Git 仓库、强制隔离 agent/<runId> 分支推送，并在 /coding 浏览器 PTY 终端直接接管工作区。
---

# 项目绑定与 Coding 终端

> **语言：** [English](./coding.md) · **简体中文**

CrewDesk 让 AI 团队直接操作真实 Git 仓库，同时在代码层严格保护主分支不被并发踩踏或误推。

## 登记与授权 Git 项目（`/team/projects`）

进入 **Team & Projects → Projects**（或在对话中对 PA 调用 `/project_manage`）：

1. 登记本地或远端 Git 仓库（`project_propose` → 审阅 Proposal 卡片 → 显式 **保存**）。
2. 通过 `project_attach` 将项目授权给指定 Worker（如后端开发、安全评审），未授权的成员无法访问该仓库。

## 独立工作区副本与 `agent/<runId>` 推送围栏

当关联了事项与项目的任务启动时：

- 后端为该事项分配 **独立的 Git 副本 / worktree**，多位 Worker 并行改代码互不干扰。
- Worker 完工调用 `project_push` 时，后端在代码层强制执行分支围栏：
  - 仅允许推送到 `agent/<runId>` 分支；
  - 试图直推 `main`、`master` 或其他分支会被直接拒绝。
- 配合每个成员的 `deny_write_paths`、`allow_write_paths` 与 `deny_commands`，防止越界写入与跨仓操作。

## 浏览器内 Coding 终端（`/coding`）

随时进入 **Work → Coding**，直接在浏览器里打开对应 Agent 工作区的交互式 PTY 终端（`/ws/coding/:id`）：

- 实时查看 `git status` 与 `git diff`；
- 在 Worker 正在修改的同一个目录里手动跑单测、构建或排障；
- 需要亲自动手微调时一键接管，无需到处找临时工作区路径。
