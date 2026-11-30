---
title: 可观测性与评测套件
description: 在 /system 查看 Run 追踪树、Token 与缓存统计、回归评测套件（/system/evals）及权限审计总览。
---

# 可观测性与评测套件

> **语言：** [English](./observability.md) · **简体中文**

CrewDesk 为每一次 Agent Run 沉淀结构化遥测与审计记录，同时严格与对话账本分离，不干扰正常阅读流。

## 运行观测面板（`/system`）

![运行观测面板](../screenshots/observability.png)

进入 **System → Observability** 掌握团队运行态与开销：

- **Run 列表与筛选**：按状态（`running` / `waiting` / `completed` / `failed` / `aborted`）、成员、模型或时间窗口检索所有 PA 与 Worker 执行记录。
- **Run 追踪树（`/system/runs/<runId>`）**：展开父子派单树，逐条查看工具耗时、错误信息与二号成员交付门判定结果（`pass` / `fail`）。
- **Token 与缓存统计**：查看 `inputTokens`、`outputTokens`、`cacheReadTokens`、`cacheWriteTokens`；未配置单价的模型干净显示 `—` 而非误导性的 `$0.0000`。
- **结果反馈**：对已结算 Run 标记通过/失败反馈，沉淀评测样本。

## 评测套件（`/system/evals`）

![回归评测与实验趋势](../screenshots/evals.png)

进入 **System → Evals** 做系统化回归验证：

- 针对特定 Agent 或 Workflow 维护版本化评测套件与用例；
- 在调整 `SOUL.md`、更新 Skill 或切换模型/引擎后一键重跑，逐条对比通过率变化。

## 权限审计与系统设置（`/system/authority`、`/system/settings`）

- **Authority（`/system/authority`）**：集中审视团队权限边界、升级记录与审批历史。
- **Settings（`/system/settings`）**：管理模型厂商 API Key（读取自动脱敏）、默认模型配置及登录口令轮换。
