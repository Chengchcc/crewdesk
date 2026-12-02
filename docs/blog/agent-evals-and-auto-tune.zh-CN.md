---
title: 告别「演示级」Agent 评测：CrewDesk 如何把真实执行引擎、三层评分器、pass^k 与 Auto-Tune 接成闭环
description: 为什么外挂玩具 Runner 和全场 LLM-as-a-Judge 扛不住生产回归？拆解 CrewDesk（ADR 0085）如何零外挂复用真实 Agent / Workflow 引擎跑隔离评测，并结合三层评分器、多轮 mockAnswers、pass^k 稳定性指标与 Auto-Tune 回归门禁打通自进化闭环。
date: 2026-12-02
tags: Evals, 可观测性, Auto-Tune, pass^k, ADR 0085, CrewDesk
image: screenshots/eval-flywheel-zh.svg
---

# 告别「演示级」Agent 评测：CrewDesk 如何把真实执行引擎、三层评分器、pass^k 与 Auto-Tune 接成闭环

只要你连续跑一周以上的 Coding Agent 或多步工作流，一定会遇到同一个尴尬时刻：

你刚改了两行 `SOUL.md`、新挂了一个 Skill、把模型从 Claude 切到 DeepSeek，或者调整了一条 Workflow DAG。怎么证明这次改动真的变好了，而不是顺手把以前稳过的三条边界悄悄改坏了？

现实里大多数团队会滑进两个极端：

1. **凭感觉测两轮对话。** 手动发两条消息，肉眼扫一眼觉得“挺顺的”就上线——三天后才发现前台 PA 在高危操作前不再向人确认了，或者改完 System Prompt 导致 Prompt Cache 命中率腰斩、账单翻倍。
2. **外挂一套玩具评测 Runner 做「演示级评测」。** 另起一个脚本直接裸调 LLM API 跑 JSON 用例，完全绕开了你线上的真实工具注册表、权限拦截、渐进式 `SKILL.md` 加载、Git worktree 隔离和上下文压缩管线。离线跑出 `96%` 皆大欢喜，一上生产照样空转、漏触 Skill 或超时。

我们在 [ADR 0085](../adr/0085-observability-telemetry-and-evals.md) 设计 [CrewDesk](https://github.com/Chengchcc/crewdesk) 的可观测性与评测体系时，给自己定了一条死规矩：**绝不测线上 Agent 的“假替身”，也不为了看一条 Trace 强绑一套 ClickHouse / Langfuse / OTel 外部运维栈。**

![CrewDesk ADR 0085 评测与 Auto-Tune 飞轮：生产遥测 → 一键沉淀为 Git *.eval.json → 隔离真实执行引擎 → 三层评分器 → pass^k A/B Diff 与 Proposal 回归门禁](../screenshots/eval-flywheel-zh.svg)

## 一、零外挂 Runner：每一次评测尝试，跑的都是真实执行引擎

沿着 CrewDesk「单一本体、概念极简」的设计哲学，我们在整个性能观察与评测体系里**不新建平行的 `trace` / `span` 表，也不维护第二套评测执行器**，只引入了两个领域名词：

- **`EvalSuite`（评测集）**：落盘在 `<dataDir>/evals/<suiteId>.eval.json` 的纯 JSON 文件（复用 Workflow 同款本地 Git 自动留痕、`tmp + rename` 原子写、历史查询与一键回滚），统一覆盖 **`skill`、`workflow`、`agent`** 三类目标。
- **`EvalRun`（评测实验）**：存在 SQLite（`eval_run` + `eval_case_result`）里的不可变实验账本，记录模型、目标快照、重复次数 `k`、总费用上限，并把每次 Case Trial 直接关联到真实的 `runId` 或 `workflowExecutionId`。

因为跑评测调用的就是生产里同一套 `Agent Run` 与 `Workflow Execution` 执行器：
- **零行为漂移**：离线测到的工具调用、Skill 激活、权限校验与压缩逻辑，和线上 100% 是同一段代码；
- **一跳直达全量 Trace**：任意失败用例点进去，直接打开 `/system/runs/[runId]` 的多跳派发树、三色耗时瀑布图、冻结的 `system_prompt` 与脱敏后的工具入参/出参。

## 二、三层评分器：确定性硬断言优先，LLM 裁判只做兜底

做 Agent 评测最容易踩的坑，是不管什么题都一律上 **LLM-as-a-Judge**。模型当裁判又慢、又贵、分数还会漂；而工程 Agent 80% 的真实故障（没触发 Skill、调错了工具、没走指定 Workflow 节点、代码跑不过单测），拿代码直接硬断言又快又稳、零成本。

CrewDesk 在 `apps/backend/src/features/evals/graders.ts` 里固化了**三层评分器**：

| 层级 | 模型开销 | 校验内容 | 适用场景 |
|---|---|---|---|
| **Layer 1：代码硬断言（Contract）** | **0 Token** | `skill_activated`、`tool_called`（支持 `argsMatch` 与 `minCalls`）、`tool_forbidden`、`workflow_outcome`（终态、必经/禁用节点、禁止预算耗尽）、`output_match`（包含/排除/正则/`jsonEquals`）、`command_check`（在 `@chengchenccc/sandbox` 跑真实单测或 typecheck） | **默认主力。** 秒出结果，零评分漂移。 |
| **Layer 2：轨迹与预算约束** | **0 Token** | 自动校验 `maxToolCalls`、`maxDurationMs`（剥离人类等待后的纯执行耗时）、`maxCostUsd` 与 `spinning === false` | 拦住“靠暴力试错 40 步蒙对最终答案”的伪通过。 |
| **Layer 3：`llm_judge`** | 1 次评审调用 | 仅在显式配置 `rubric` 时启用，输出结构化 `{ pass, score: 1..5, reason }`（可指定独立评审模型） | **按需启用**，只用于代码 Review、调研报告等开放式文本质量评估。 |

## 三、为什么必须看 `pass^k`，而不是单次 `pass@1`

单次通过率极具欺骗性。只要在评测集里把重复次数设为 `trials = k > 1`，CrewDesk 会同时算出两个完全不同含义的指标：

- **`pass@k`**（`k` 次里至少过 1 次）：反映**能力上限**——*这个模型到底能不能做出来？*
- **`pass^k`**（`k` 次里**全部通过**）：反映**生产稳定性**——*我敢不敢把它放进凌晨三点无人值守的循环里？*

算一笔直白的账：假设一个 Agent 单次通过率是 `75%`（`p = 0.75`），连跑 `k = 3` 次：

- `pass@3` 高达 **`98.4%`**（`1 - 0.25^3`），看起来几乎完美；
- **`pass^3` 却只有 `42.2%`**（`0.75^3`）——真放进多步无人值守流程里，失败比成功还频繁。

在 `/system/evals` 的 **Baseline vs Candidate A/B Diff** 对比页里，系统不仅并排展示通过率、`pass^k`、P95 耗时、费用与 Cache 命中率变化，还会把所有 **`Pass → Fail` 退化项直接置顶标红**，每条都能一键点进对应的 Run Trace 查根因。

![CrewDesk 功能评测面板：用例编辑、三层评分器、通过率趋势图与 A/B Diff 对比](../screenshots/evals.png)

## 四、用真实引擎跑评测，如何做到「零污染、不卡死、不乱花钱」？

直接复用生产执行器听起来很爽，但工程上必须同时堵死五个风险口：

1. **遥测与通知彻底隔离。** 评测触发的 Run 统一携带 `authorization: "eval:<evalRunId>"`（Workflow 携带 `triggered_by: "eval:<evalRunId>"`）。`/system` 生产大盘默认锁定 `scope=production` 自动剔除评测记录，评测结果**绝不**发飞书通知、也不污染 `/today` 待办收件箱。
2. **临时 Git Worktree 用完即收。** 代码类用例配置 `fixture.projectId` 后，从项目 Git mirror 拉出独立临时 worktree（不建生产 `Requirement` 行），跑完 Agent 与 `command_check` 自动清理回收。
3. **外发副作用工具自动 Dry-run 拦截。** 评测上下文里，外发消息、不可逆写操作等 Product Tools 自动进入记录拦截模式：返回模拟成功回执，并把完整入参写进 `product_tool_call` 供 `tool_called` 断言，绝不触发真实外部副作用。
4. **多轮人类回复模拟：`fixture.mockAnswers`（`mock-ask.ts`）。** 一个合格的前台 PA 遇到模糊高危需求时，*本来就应该*先调 `ask_question` 问人。为了不让自动化评测卡死在人工门上，用例可以按 `questionId`、关键词 `match` 或轮次顺序配置 `mockAnswers`，全自动验证 **「先提问澄清 → 拿到回答 → 准确派单」** 的完整多轮链路。
5. **费用硬熔断与局部重跑。** 每次 `EvalRun` 带服务端并发上限（默认 `2`）与硬预算 `maxTotalCostUsd`，触顶立即停止未启动用例并标记 `budget_stopped`；调优 Prompt 时还支持 **单 Case 试跑** 与 **一键仅重跑失败项**，不重复烧钱。

### 一份通过实测校验的 `.eval.json` 样例

下面这份 `pa-dispatch-and-clarify.eval.json` 已直接通过后端 `parseEvalSuite()` Zod 强校验，一次演示了多轮 `mockAnswers`、工具契约断言、禁用工具红线与轨迹预算：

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

## 五、不撒谎的生产遥测 + 「生产 → 评测 → Auto-Tune」自进化飞轮

如果离线评测集不能吸收线上真实踩过的坑，过两周就会变成僵尸测试。CrewDesk 把整条闭环串成了三步：

1. **剥离干扰的真实性能遥测（`/system`）。** 以前把人类花三小时点审批的等待时间也算进模型耗时，P95 根本没法看。现在每次 Run 的瀑布图严格拆成 **`model` / `tool` / `human_wait`** 三段，单独算**纯执行 P50/P95**、**TTFT（首字延迟）**、**Prompt Cache 命中率**（`cacheRead / (input + cacheRead)`）与按工具维度的错误率排行；顶部 **AI 健康摘要**直接把整个时间窗压缩成 Top 1–3 条高价值异常，不用肉眼翻日志。
2. **一键把线上事故沉淀成回归用例（`run_feedback` + `eval_case_add`）。** 在任意失败、空转或偏航的线上 Run 上点 👎、跑一次 `run_diagnose` 根因诊断，再点 **「加入评测集」**——系统自动抽取这次执行的真实输入、激活过的 Skill 与工具路径，一键提交到 `<dataDir>/evals/*.eval.json` 的 Git 历史里。
3. **带回归门禁的 Auto-Tune（`eval_auto_tune` + 提议 ≠ 保存）。** 我们不让自动调优器静默篡改线上 Prompt：`eval_auto_tune` 产出的 `SOUL.md`、模型或思考力度调整建议，全部落成一张 **Proposal 卡片**，先过 **Proposal 评测回归门禁**，让你亲眼看到 `pass^k`、P95 耗时和成本的前后对比，点头采纳才生效。

![CrewDesk 可观测大盘：AI 健康摘要、剥离人工等待的纯执行耗时、Prompt Cache 命中率与 7 日成功率趋势](../screenshots/observability.png)

更省心的是，整套诊断与评测工具（`run_diagnose`、`eval_list`、`eval_inspect`、`eval_run`、`eval_diff`、`eval_case_add`、`eval_auto_tune`）都已经接进前台 PA 的 Product Tools。你可以直接在聊天框里对 PA 说一句：*「查一下刚才那次 Run 为什么空转，沉淀成回归用例，帮我调紧 `SOUL.md` 跑完 A/B Diff 给我看，没退化我再点保存。」*

在 Loop Engineering 里，**Workflow** 和 **Super Agent** 负责让团队把活干出来，而 **Evals** 负责确保你每一次改 Prompt、升级 Skill、换新模型，都是在真正往前走，而不是拆东墙补西墙。

---

**CrewDesk 架构与实战系列全览：**
- [Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上](../workflow-vs-super-agent/) —— 收敛型与发散型循环的统一底座（ADR 0086）
- [从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」](../from-agent-loop-to-workflow-engine/) —— 为什么删掉独立 Loop 子系统、改用无环 DAG + 预算返工
- [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/) —— 前台零执行权限的 PA 注意力防火墙
- [拆解 `oma`：安全沙箱、权限分类、上下文压缩，以及和 `pi` 相比怎么样](../oma-coding-agent-runtime/) —— 每次评测 Trial 底层运行的独立 Coding Agent 引擎
- [ADR 0085 原文](../adr/0085-observability-telemetry-and-evals.md) · [可观测性与评测指南](../../docs/zh/observability/)
