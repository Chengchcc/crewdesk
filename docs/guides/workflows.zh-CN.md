---
title: Workflow 编排与定时提醒
description: 在 /workflows 可视化编排 agent、沙箱 script 与 human 节点、JSON-Logic 条件路由、cron 定时触发以及会话内 /reminder_manage。
---

# Workflow 编排与定时提醒

> **语言：** [English](./workflows.md) · **简体中文**

把需要稳定复用的多步例行任务——如每周 Wiki 巡检、夜间质量门禁、发版核验清单——沉淀为声明式 **Agentic Workflow**（`/workflows`），或使用轻量的会话内 **Reminder**。

![Workflow DAG](../screenshots/workflow-execution.png)

## 可视化 DAG 编辑器（`/workflows`）

进入 **Work → Workflows** 创建、编辑、手动触发与追踪 `*.workflow.json` 工作流。

### 五类节点

| 节点类型 | 用途 | 关键行为 |
|---|---|---|
| **`start`** | 流程起点与入参 | 声明运行输入参数或初始产物地址。 |
| **`agent`** | 派发一次 Agent Run | 指定 `agentId` 与可选 `model` 覆盖；支持用 JSON `outputSchema` 强约束结构化输出。 |
| **`script`** | 沙箱确定性脚本 | 在 Linux `bubblewrap` / macOS `sandbox-exec` 中执行，断网、独立 PID 命名空间、禁读 `dataDir` 与 `.env`（需设置 `WORKFLOW_SCRIPTS_ENABLED=1` 显式开启）。 |
| **`human`** | 人工确认 / 表单节点 | 暂停执行（`waiting_human`），在执行详情页与 `/today` 弹出审批或填表卡片。 |
| **`end`** | 终态节点 | 记录最终成功/失败状态与输出。 |

### 条件路由与产物接力

- **JSON-Logic 条件边**：按上游 `agent` 结构化输出或 `human` 表单字段分支路由。
- **冻结路由**：条件边在节点完成瞬间求值并冻结进 `CompletionRecord.routedTo`，历史回放完全确定。
- **汇合语义**：多路汇聚采用 `any-of` 语义。
- **产物接力**：节点间直接传递 `artifacts://<folder>/<filename>` 地址。

## 侧边对话起草工作流（`/workflow_design`）

1. 在工作流编辑器右侧边栏调用 `/workflow_design`，描述目标流程；
2. PA 生成 DAG 并自动通过 `parseWorkflow` 强校验；
3. 遵循 **提议 ≠ 保存**：草案以未保存提案展示在画布中，确认每个节点、边与定时触发器后再 `Ctrl+S` / `Cmd+S` 保存生效。

## Cron 定时触发与实时执行追踪

- 在编辑器 **Triggers** 面板配置 UTC cron（例如每周日 03:00 UTC：`0 3 * * 0`）。
- 在 `/workflows/<id>/executions/<executionId>` 通过 SSE 实时追踪各节点状态、日志、产物，直接响应 `human` 表单或安全中止执行。

## 会话内定时提醒（`/reminder_manage`）

针对单个会话的轻量一次性提醒或周期巡检，直接在 `/chat` 调用 `/reminder_manage`：

- `remind_me`：「每周一 09:00 UTC 提醒我复盘进行中的 Requirements。」
- `reminder_list`：列出当前会话生效中的全部提醒。
- `reminder_cancel`：取消指定提醒。
