---
title: 四引擎接入（ACP）
description: 在同一支 CrewDesk 团队中混用 oma、Claude Code、pi 与 omp，统一走 Agent Client Protocol（ACP）子进程边界。
---

# 四引擎接入（ACP）

> **语言：** [English](./harnesses.md) · **简体中文**

CrewDesk 通过统一的 stdio **Agent Client Protocol（ACP）** 子进程边界驱动 **四个 Coding 引擎**。按成员自由切换底层引擎，完全不影响 Web 控制台、飞书机器人、审批流与产物机制。

![多引擎团队](../screenshots/team.png)

## 支持的四个引擎

| 引擎 | 标识 | 特点与推荐岗位 |
|---|---|---|
| **`oma`** | `oma` | 随 CrewDesk 内置的 CLI/TUI 与 ACP 运行时，开箱即用；内置 todo、渐进式技能、上下文压缩与独立 TUI。适合 PA 与通用 Worker。 |
| **Claude Code** | `claude` | 深度仓库重构与编码体验出色，适合前后端开发 Worker。 |
| **`pi`** | `pi` | 轻量可控，适合搭配差异化模型担任独立评审员（解除二号成员交付门）。 |
| **`omp`** | `omp` | 模型目录丰富、调研与工具链强，适合架构调研与深度分析 Worker。 |

## 单次隔离 ACP 执行模型

1. **一次 Run = 一个独立子进程**：每次执行按冻结后的成员配置与 Product MCP 清单拉起独立子进程，跑完即回收。
2. **原生 Session 续接**：跨轮上下文依赖各引擎原生 session ref（`session/new` / `session/load`），避免长驻 daemon 状态漂移。
3. **多端完全一致**：无论底层是 `oma`、`claude`、`pi` 还是 `omp`，思考流、工具步骤、Ask 问答与审批卡都会一致投影到 Web 与飞书。

## 为成员指派引擎与检查可用性

- 进入 **Team & Projects → Members**（`/team`）或对话调用 `/member_manage` 为每个成员指定引擎与默认模型。
- 使用 `claude`、`pi` 或 `omp` 时，确保对应二进制已安装并在后端运行用户的 `PATH` 中；后端会自动探测可启动性并在团队页与模型选择器中提示。
