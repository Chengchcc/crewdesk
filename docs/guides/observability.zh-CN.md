---
title: 可观测性、回归评测与 Auto-Tune
description: 零日志 AI 健康摘要、一键根因诊断、带工具沙箱与 mockAnswers 的 Functional Evals、实验通过率趋势图，以及 Auto-Tune 提案与回归门禁。
---

# 可观测性、回归评测与 Auto-Tune

> **语言：** [English](./observability.md) · **简体中文**

CrewDesk 为每一次 Agent Run 记录独立的结构化遥测（不污染权威对话账本 `conversation_ledger`），并将**面向注意力管理的异常压缩**与**AI-Native 自进化评测闭环**打通在一起。

## 运行观测面板（`/system`）—— 零日志注意力管理

![运行观测面板](../screenshots/observability.png)

进入 **System → Observability**，无需逐页翻原始日志即可掌握团队健康度：

- **AI 健康摘要（AI Health Brief）**：自动将当前时间窗压缩为最值得关注的 **Top 1–3 条异常**（疑似空转、高频失败归因、高错误率工具或路由质量信号），并提供一键 **Ask PA to diagnose / tune**；全部正常时自动收起为一行绿灯摘要。
- **真实耗时与核心指标**：剔除人工审批等待后的真实活跃耗时（`Active Latency`）、**Prompt 缓存命中率**、**首字延迟 TTFT（`p50` / `p95`）**、**质量信号**（`unasked` / `unrouted` / `corrected`）、**7 天成功率**与 **24h Token 活动曲线**（支持按需展开原始图表）。
- **作用域隔离与筛选**：区分 `Production` 与 `Eval runs`（`scope=production|eval|all`），按成员、模型与时间窗（`1h` / `24h` / `7d` / `30d`）快速过滤。
- **Run 追踪树与一键根因诊断（`/system/runs/<runId>`）**：展开父子派单树与每步工具耗时，通过规则 + AI 联合诊断（`run_diagnose`）快速定位空转、工具报错或路由偏差。
- **诚实的 Token 与成本统计**：完整统计 `inputTokens`、`outputTokens`、`cacheReadTokens` 与 `cacheWriteTokens`；未配置单价的自定义模型干净显示 `—`，不伪造 `$0.0000`。

## 回归评测与自动调优（`/system/evals`）

![回归评测与实验趋势](../screenshots/evals.png)

进入 **System → Evals**，基于 Git 版本化的 `<dataDir>/evals/*.eval.json` 套件构建自进化质量闭环：

- **可视化用例构建与三层评分器**：面向 **Member（成员）**、**Skill（技能）** 或 **Workflow（工作流）** 编写确定性断言（`tool_called`、`tool_forbidden`、`skill_activated`、`workflow_outcome`、`output_match`、`command_check`）与语义评分 `llm_judge`。
- **工具沙箱拦截与 `mockAnswers`**：评测执行自动拦截写操作类工具，确保不污染线上数据；同时支持通过 `fixture.mockAnswers` 模拟多轮人工回复 `ask_question`。
- **实验通过率趋势图与 A/B Diff**：直观追踪不同模型、提示词与推理强度下的通过率爬坡（如 `63% → 88% → 100%`）和 P95 延迟变化，并在 **A/B Diff** 中逐例对比回归与改进。
- **Auto-Tune 调优提案与回归门禁**：触发 `eval_auto_tune`（或点击 **Tune & rerun**），AI 旋钮顾问会生成可对比的 **Proposal 卡片**（遵循 `提议 ≠ 保存`），并经 **Proposal Eval Regression Gate（提案回归门禁）** 验证后由你决定采纳。

### PA 内置的诊断与评测 Product MCP 工具

你可以直接用自然语言让 PA 操作整套诊断与评测闭环：

- `run_diagnose` — 对失败、慢响应或疑似空转的线上 Run 做根因诊断。
- `eval_list` / `eval_inspect` / `eval_run` / `eval_diff` — 查看套件、启动实验与对比基线/候选实验差异。
- `eval_case_add` — 将真实线上失误或 Rewind/Replay 实验固化为版本化回归用例。
- `eval_auto_tune` — 基于失败样本提出模型/提示词/推理强度调优提案。

## 权限审计与系统设置（`/system/authority`、`/system/settings`）

- **Authority（`/system/authority`）**：集中审视团队权限边界、升级记录与审批历史。
- **Settings（`/system/settings`）**：管理模型厂商 API Key（读取自动脱敏）、默认模型配置及登录口令轮换。
