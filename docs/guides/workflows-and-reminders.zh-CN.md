---
title: Agentic Workflow 编排与定时提醒
description: 使用可视化 DAG 编排器组合 agent、沙箱 script 与 human 节点、JSON-Logic 条件路由、cron 定时触发与会话内提醒。
---

# Agentic Workflow 编排与定时提醒

> **语言：** [English](./workflows-and-reminders.md) · **简体中文**

当一项多步流程需要稳定复用——例如夜间巡检、每周 Wiki 健康检查、发版核验清单或自动化分诊——你可以把它沉淀为声明式 **Agentic Workflow**（`/workflows`），或用轻量 **Reminder** 定时触发。

## 可视化 DAG 编辑器（`/workflows`）

进入 **Work → Workflows** 创建、编辑、手动运行与追踪工作流（`*.workflow.json`）。

![Workflow DAG](../screenshots/workflow-execution.png)

### 五类节点

| 节点类型 | 用途 | 关键配置 |
|---|---|---|
| **`start`** | 流程入口与初始输入 | 声明运行入参或输入产物地址。 |
| **`agent`** | 派发一次 Agent Run | 指定 `agentId`、可选 `model` 覆盖、Prompt 模板，以及可选的 JSON `outputSchema` 强约束结构化输出。 |
| **`script`** | 进程沙箱内运行确定性脚本 | 在 Linux `bubblewrap` / macOS `sandbox-exec` 沙箱中执行，断网、独立 PID 命名空间、禁止读取 `dataDir` 与 `.env`（需设置 `WORKFLOW_SCRIPTS_ENABLED=1` 显式开启）。 |
| **`human`** | 人工审批 / 表单收集节点 | 暂停执行（`waiting_human`），并在执行详情页与 Today 收件箱弹出审批或填表卡片。 |
| **`end`** | 终态节点 | 标记成功或失败并输出最终结果。 |

### 条件路由与产物接力

- **JSON-Logic 条件边**：按上游 `agent` 结构化输出或 `human` 决策结果分支路由。
- **冻结路由（Frozen Routing）**：条件边在节点完成瞬间求值并冻结进 `CompletionRecord.routedTo`，历史执行回放绝不漂移。
- **汇合语义**：多路汇聚采用 `any-of` 语义。
- **带类型产物接力**：上游产出的 `artifacts://<folder>/<filename>` 可直接传给下游节点审阅或处理。

## 用对话设计工作流（`/workflow_design`）

工作流编辑器右侧内置 **PA 侧边会话面板**：

1. 在侧边栏输入 `/workflow_design`，直接描述你要的流程，例如：
   > 「`/workflow_design`：每周日 03:00 UTC 跑一次 Wiki 巡检，发现问题先停在人工确认节点，通过后再输出审计报告产物。」
2. PA 生成节点图并自动走 `parseWorkflow` 做严格 Schema 校验。
3. 严格遵守 **提议 ≠ 保存**：草案以未保存提案送进画布，你可以逐个检查节点、边与定时触发器，确认无误再 `Ctrl+S` / `Cmd+S` 保存生效。

## Cron 定时触发与实时执行追踪

- **定时触发**：在编辑器 Trigger 面板配置 UTC cron 表达式（如每天 04:00 UTC：`0 4 * * *`）。
- **实时执行页**（`/workflows/<id>/executions/<executionId>`）：通过 SSE 实时查看每个节点的耗时、输入输出与产物，直接在页面里响应 `human` 表单或安全取消执行。

## 会话内定时提醒（`/reminder_manage`）

如果只需要轻量的一次性提醒或单会话周期巡检，无需建完整 DAG，直接在 `/chat` 调用 `/reminder_manage`：

- 「明天 09:00 UTC 提醒我检查灰度库迁移状态。」（`remind_me`）
- 「列出当前会话里生效中的提醒。」（`reminder_list`）
- 「取消每周依赖检查提醒。」（`reminder_cancel`）

到点时后端自动唤醒对应会话的 PA 执行，并同步推送到 Web 与飞书。
