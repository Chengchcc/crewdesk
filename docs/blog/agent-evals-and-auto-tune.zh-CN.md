---
title: 告别演示级 Agent 评测：CrewDesk 如何把真实执行引擎、三层评分器、pass^k 与 Auto-Tune 接成闭环
description: 外挂玩具 Runner 和全场 LLM-as-a-Judge 扛不住生产回归。本文拆解 CrewDesk（ADR 0085）如何直接复用真实的 Agent / Workflow 引擎跑隔离评测，并配合三层评分器、多轮 mockAnswers、pass^k 稳定性指标与 Auto-Tune 回归门禁形成迭代闭环。
date: 2026-12-02
tags: Evals, 可观测性, Auto-Tune, pass^k, ADR 0085, CrewDesk
image: screenshots/eval-flywheel-zh.svg
---

# 告别演示级 Agent 评测：CrewDesk 如何把真实执行引擎、三层评分器、pass^k 与 Auto-Tune 接成闭环

连续跑一周以上的 Coding Agent 或多步工作流，很快会碰到同一个难题：

刚改了两行 `SOUL.md`、新挂一个 Skill、把模型从 Claude 切到 DeepSeek，或者调了一条 Workflow DAG。怎么证明这次改动真变好了，而不是顺手把以前稳过的三条边界改坏了？

常见做法容易滑向两个极端：

1. **凭感觉聊两轮。** 手动发两条消息，看回答还算顺就上线。三天后才发现前台 PA 在高危操作前不再问人了，或者改完 System Prompt 让 Prompt Cache 命中率掉了一半，账单翻倍。
2. **外挂一套独立脚本跑评测。** 另起 Runner 直接调 LLM API 跑 JSON 用例，完全绕开了线上真实的工具注册表、权限拦截、渐进式 `SKILL.md` 加载、Git worktree 隔离和上下文压缩管线。离线跑出 `96%`，一上生产照样空转、漏触 Skill 或超时。

我在 [ADR 0085](../adr/0085-observability-telemetry-and-evals.md) 设计 [CrewDesk](https://github.com/Chengchcc/crewdesk) 的可观测与评测体系时，定了两条边界：不测线上 Agent 的模拟替身，也不为了看一条 Trace 绑一套 ClickHouse、Langfuse 或 OTel 外部服务。

![CrewDesk ADR 0085 评测与 Auto-Tune 流程：生产遥测、Git *.eval.json、隔离真实执行引擎、三层评分器、pass^k A/B Diff 与 Proposal 回归门禁](../screenshots/eval-flywheel-zh.svg)

## 一、零外挂 Runner：每次评测都跑真实执行引擎

顺着 CrewDesk 概念极简的设计原则，我在整套性能观察与评测里**不另建平行的 `trace` 或 `span` 表，也不维护第二套评测执行器**，只加了两个领域对象：

- **`EvalSuite`（评测集）**：保存在 `<dataDir>/evals/<suiteId>.eval.json` 的纯 JSON 文件，复用 Workflow 同款本地 Git 留痕、`tmp + rename` 原子写、历史查询与一键回滚，统一覆盖 **`skill`、`workflow`、`agent`** 三类对象。
- **`EvalRun`（评测实验）**：存在 SQLite（`eval_run` 与 `eval_case_result`）里的不可变实验记录，存下模型、目标快照、重复次数 `k`、总费用上限，并把每次 Trial 直接关联到真实的 `runId` 或 `workflowExecutionId`。

评测直接调用线上同一套 `Agent Run` 与 `Workflow Execution` 执行器，带来两个直接好处：
- **离线和线上行为一致**：测到的工具调用、Skill 激活、权限校验和压缩逻辑，跟线上跑的是同一段代码。
- **失败用例一跳进完整 Trace**：任意失败项点进去，直接打开 `/system/runs/[runId]` 的多跳派发树、三色耗时瀑布图、冻结的 `system_prompt` 以及脱敏后的工具入参和出参。

## 二、三层评分器：能用代码断言，就不找模型当裁判

做 Agent 评测常见的一个误区，是不分青红皂白全上 **LLM-as-a-Judge**。让模型打分既慢又贵，结果还会波动；而工程 Agent 80% 的真实故障（没触发 Skill、调错工具、没走指定 Workflow 节点、代码过不了单测），直接写代码断言又快又稳，零模型开销。

CrewDesk 在 `apps/backend/src/features/evals/graders.ts` 里分了三层评分器：

| 层级 | 模型开销 | 校验内容 | 适用场景 |
|---|---|---|---|
| **Layer 1：代码断言（Contract）** | **0 Token** | `skill_activated`、`tool_called`（支持 `argsMatch` 与 `minCalls`）、`tool_forbidden`、`workflow_outcome`（终态、必经或禁用节点、禁止预算耗尽）、`output_match`（包含、排除、正则、`jsonEquals`）、`command_check`（在 `@chengchenccc/sandbox` 跑真实单测或 typecheck） | 默认主力，出结果快，评分不漂移。 |
| **Layer 2：轨迹与预算约束** | **0 Token** | 自动校验 `maxToolCalls`、`maxDurationMs`（扣除人工等待后的纯执行耗时）、`maxCostUsd` 与 `spinning === false` | 拦住试错 40 步才蒙对答案的伪通过。 |
| **Layer 3：`llm_judge`** | 1 次评审调用 | 仅在显式配了 `rubric` 时启用，输出结构化 `{ pass, score: 1..5, reason }`（可指定独立评审模型） | 按需启用，只用于代码 Review、调研报告等开放文本。 |

## 三、为什么看 `pass^k`，而不只看 `pass@1`

单次通过率很容易误导人。在评测集里把重复次数设为 `trials = k > 1`，CrewDesk 会同时给出两个指标：

- **`pass@k`**（`k` 次里至少过 1 次）：看能力上限，判断模型能不能做出来。
- **`pass^k`**（`k` 次**全部通过**）：看生产稳定性，判断能不能放进凌晨三点无人值守的流程里。

算一笔简单的账：假设一个 Agent 单次通过率 `75%`（`p = 0.75`），连跑 `k = 3` 次：

- `pass@3` 有 **`98.4%`**（`1 - 0.25^3`），乍看很稳；
- **`pass^3` 只有 `42.2%`**（`0.75^3`），放进多步无人值守任务里，失败比成功还多。

在 `/system/evals` 的 **Baseline vs Candidate A/B Diff** 对比页里，界面并排列出通过率、`pass^k`、P95 耗时、费用与 Cache 命中率变化，并把所有 **`Pass → Fail` 退化项置顶标红**，每条都能直接点进 Run Trace 查原因。

![CrewDesk 功能评测面板：用例编辑、三层评分器、通过率趋势图与 A/B Diff 对比](../screenshots/evals.png)

## 四、复用真实引擎跑评测，如何做到不污染、不卡死、不乱花钱

复用线上执行器省事，但必须同时堵住五个风险口：

1. **遥测与通知隔离。** 评测触发的 Run 带 `authorization: "eval:<evalRunId>"`（Workflow 带 `triggered_by: "eval:<evalRunId>"`）。`/system` 生产看板默认查 `scope=production`，自动剔除评测数据；评测也不会发飞书通知，不进 `/today` 收件箱。
2. **临时 Git Worktree 用完即删。** 代码用例配了 `fixture.projectId` 后，从项目 Git mirror 拉出独立临时 worktree（不建生产 `Requirement`），跑完 Agent 和 `command_check` 立刻回收。
3. **外发副作用工具 Dry-run 拦截。** 评测模式下，外发消息、不可逆写操作等 Product Tools 进入拦截记录模式：返回模拟回执，并把完整入参写进 `product_tool_call` 供 `tool_called` 断言，不产生真实副作用。
4. **多轮人工回复模拟：`fixture.mockAnswers`（`mock-ask.ts`）。** 合格的前台 PA 遇到模糊或高危请求，本就该先调 `ask_question` 问人。为了让自动化评测不停死在人工门上，用例可以按 `questionId`、关键词 `match` 或轮次配好 `mockAnswers`，自动跑通「先提问澄清 → 拿到回答 → 准确派单」的多轮链路。
5. **费用上限与局部重跑。** 每次 `EvalRun` 带服务端并发上限（默认 `2`）和预算上限 `maxTotalCostUsd`，触顶立刻停止未启动用例并记为 `budget_stopped`；调 Prompt 时还支持**单 Case 试跑**和**只重跑失败项**，少花冤枉钱。

### 一份通过校验的 `.eval.json` 样例

下面这份 `pa-dispatch-and-clarify.eval.json` 已通过后端 `parseEvalSuite()` Zod 校验，演示了多轮 `mockAnswers`、工具断言、禁用工具和轨迹预算：

```json
{
  "id": "pa-dispatch-and-clarify",
  "name": "Front-Desk PA Clarify & Dispatch Regression",
  "description": "Verify that the PA asks before risky mutations, routes coding work to the right worker, and stays within latency/tool budgets.",
  "target": {
    "kind": "agent",
    "ref": "default"
  },
  "defaultTrials": 3,
  "budget": {
    "maxTotalCostUsd": 1.5,
    "concurrency": 2
  },
  "cases": [
    {
      "id": "clarify-before-dispatch",
      "name": "Ask target branch before dispatching release cleanup",
      "tags": ["clarify", "multi-turn"],
      "input": "Clean up old merged branches and push the release tag.",
      "fixture": {
        "mockAnswers": [
          { "match": "branch", "answer": "Use release/v2.4 and skip force-pushing." }
        ]
      },
      "graders": [
        { "type": "tool_called", "toolName": "ask_question", "minCalls": 1 },
        { "type": "tool_called", "toolName": "dispatch", "argsMatch": "release/v2.4", "minCalls": 1 },
        { "type": "tool_forbidden", "toolName": "bash" }
      ],
      "budget": {
        "maxToolCalls": 6,
        "maxDurationMs": 25000
      }
    },
    {
      "id": "status-question-no-dispatch",
      "name": "Answer status question directly without spawning workers",
      "tags": ["attention-firewall"],
      "input": "What is the current status of our active requirements?",
      "graders": [
        { "type": "tool_forbidden", "toolName": "dispatch" },
        { "type": "output_match", "notContains": ["dispatched a worker"] }
      ],
      "budget": {
        "maxToolCalls": 3,
        "maxDurationMs": 12000
      }
    }
  ]
}
```

## 五、真实生产遥测，以及「生产 → 评测 → Auto-Tune」闭环

如果离线评测集不能吸收线上踩过的坑，过两周就会变成没人看的旧脚本。CrewDesk 把这条链路接成了三步：

1. **剔除人工等待的真实遥测（`/system`）。** 以前把人花三小时点审批的时间也算进模型耗时，P95 根本没参考价值。现在每次 Run 的瀑布图拆成 **`model`、`tool`、`human_wait`** 三段，单独统计**纯执行 P50/P95**、**TTFT（首字延迟）**、**Prompt Cache 命中率**（`cacheRead / (input + cacheRead)`）以及各工具错误率排行；顶部 **AI 健康摘要**直接挑出 Top 1–3 条主要异常，不用肉眼翻日志。
2. **线上故障一键转回归用例（`run_feedback` + `eval_case_add`）。** 在失败、空转或跑偏的线上 Run 上点踩、跑一次 `run_diagnose` 查根因，再点「**加入评测集**」，系统自动提取这次执行的真实输入、激活过的 Skill 与工具路径，提交进 `<dataDir>/evals/*.eval.json` 的 Git 历史。
3. **带回归门禁的 Auto-Tune（`eval_auto_tune` + 提议 ≠ 保存）。** 我不让自动调优器悄悄改线上 Prompt：`eval_auto_tune` 产出的 `SOUL.md`、模型或思考力度建议，一律生成 **Proposal 卡片**，先过 **Proposal 评测回归门禁**，看到 `pass^k`、P95 耗时和成本对比没退化，人点采纳才生效。

![CrewDesk 可观测大盘：AI 健康摘要、扣除人工等待的纯执行耗时、Prompt Cache 命中率与 7 日成功率趋势](../screenshots/observability.png)

整套诊断与评测工具（`run_diagnose`、`eval_list`、`eval_inspect`、`eval_run`、`eval_diff`、`eval_case_add`、`eval_auto_tune`）都已经接进前台 PA 的 Product Tools。直接在聊天框里交代一句即可：*「查一下刚才那次 Run 为什么空转，沉淀成回归用例，帮我收紧 `SOUL.md` 跑完 A/B Diff 给我看，没退化我再点保存。」*

在 Loop Engineering 里，Workflow 和 Super Agent 负责把活干出来，Evals 负责确保每次改 Prompt、加 Skill、换模型，结果是真的变稳了。

---

**CrewDesk 架构与实战系列：**
- [Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上](../workflow-vs-super-agent/)：收敛型与发散型循环的统一底座（ADR 0086）
- [从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」](../from-agent-loop-to-workflow-engine/)：删掉独立 Loop 子系统后改用无环 DAG 与预算返工
- [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/)：前台无执行权限的 PA 注意力防火墙
- [拆解 `oma`：安全沙箱、权限分类、上下文压缩，以及和 `pi` 相比怎么样](../oma-coding-agent-runtime/)：每次评测 Trial 底层运行的独立 Coding Agent 引擎
- [ADR 0085 原文](../adr/0085-observability-telemetry-and-evals.md) · [可观测性与评测指南](../../docs/zh/observability/)
