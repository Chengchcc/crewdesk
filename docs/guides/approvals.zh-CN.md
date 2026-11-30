---
title: 审批、Ask 问答与权限围栏
description: 详解刷新不丢失的持久化 Ask 问答卡片、超时默认拒绝的 Fail-Closed 工具审批，以及成员级路径与命令围栏。
---

# 审批、Ask 问答与权限围栏

> **语言：** [English](./approvals.md) · **简体中文**

CrewDesk 中每一次人在环（HITL）交互都先持久化进 SQLite（`pending_action`）再推送到界面——刷新页面、关闭标签页甚至重启后端都不会丢失状态。

## 持久化 Ask 问答卡片（`ask_question`）

当 PA 或升级上来的 Worker 需要你做产品决策（例如定时周期、保留天数、实现方案取舍）时，运行会暂停并展示 **AskQuestionCard**：

- 支持 **单选**、**多选** 与 **自由文本补充**；
- 填写中的草稿自动持久化保存；
- 提交后固化为 **Answered 问答记录卡片**，原位夹在提问前后的回复之间，自动把选项值还原为可读文案（如 `先搁置：只留草案，暂不动代码`），刷新页面后依然完整呈现。

## Fail-Closed 工具审批

以下情况会触发 **Approval Card** 并挂起当前 Run：

- 成员对该工具的 `permissionMode` 为 `"ask"`；
- 当前任务声明了不可逆风险（`irreversible`）；
- 工具调用超出本次 Run 冻结的策略范围。

审批卡片完整呈现工具名、入参与拦截理由：

| 操作 | 结果 |
|---|---|
| **允许（Approve）** | 立即恢复挂起的 Run 并放行该次调用。 |
| **拒绝（Deny）** | 拦截调用并将拒绝结果交回模型处理。 |
| **超时未处理** | **默认拒绝（Fail-Closed）**——无人响应的审批绝不自动放行。 |

## 成员级路径与命令围栏

在 `/team/<agentId>/edit` 中为每个 Worker 单独配置硬围栏：

- **`permissionMode`**：`ask`（逐次审批）、`auto`（策略内放行）或 `deny`；
- **`allow_write_paths` / `deny_write_paths`**：限制可写路径，阻止工作区逃逸；
- **`deny_commands`**：在执行前拦截匹配的高危 shell 命令；
- **Git 推送边界**：`project_push` 仅放行 `agent/<runId>` 分支，直推 `main`/`master` 恒被拒绝。
