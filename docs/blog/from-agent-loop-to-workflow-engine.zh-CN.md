---
title: 删掉自研 Loop 子系统之后：为什么我把 Agent 返工做成「无环 DAG + 追加尝试行」
description: 复盘我在 CrewDesk 里亲手建过又删掉独立 Loop 引擎（LOOP.md + 文件回写状态）的真实教训：为什么外层裸 while 循环容易失控且难审计，以及如何用「前向无环图 + 强制预算返工边 + SQLite 追加尝试账本」做出可崩溃续跑的外层控制面。
date: 2026-12-01
tags: Workflow 引擎, Loop Engineering, Agent Loop, 架构复盘
image: screenshots/workflow-loop-architecture-zh.svg
---

# 删掉自研 Loop 子系统之后：为什么我把 Agent 返工做成「无环 DAG + 追加尝试行」

Coding Agent 的内核剥开包装，大多是同一段五行代码：

```text
while (模型发出 tool_call):
  result = execute(tool_call)
  messages.push(result)
```

这层**内层 Agent Loop** 在人机交互时非常顺手：丢给它一个仓库和报错，它自己查代码、改补丁、跑测试，直到报错消失。但只要你想把它放进凌晨三点无人值守的流程里（比如每晚自动修 CI、写代码加独立验收），单靠内层 `while` 循环很快就会撞上四件事：没有外部预算上限、自己写完自己审容易放水、遇到高危决策停不下来等人类审批、崩在半路后账本里只剩一长串原始聊天日志。

早期做 [CrewDesk](https://github.com/Chengchcc/crewdesk) 时，我顺着外层循环的直觉，真的写过一整套独立的 **`Loop` 子系统**（`LOOP.md`、`loopStep`、`loop-generator` / `loop-verifier`，再靠脚本回写 `.workflows/loop.js` 的元数据）。

跑了一段时间，我把整个 `Loop` 子系统删掉了。这篇复盘记录那套设计具体怎么坏的，以及后来改成的「图拓扑严格无环 + 执行记录追加尝试行」是怎么落地的。

![从内层 Agent Loop 到无环声明式工作流引擎：节点内保留 Agent Loop，节点外用预算返工边、SQLite 追加尝试账本与共享 Worktree 控场](../screenshots/workflow-loop-architecture-zh.svg)

## 一、独立 `Loop` 子系统踩中的四个真实痛点

外层循环的部件本身没有错（定时调度、隔离 Worktree、Maker / Checker 分离、持久化状态），错在我当时选了「**文件回写状态 + 外层 `while`**」来承载它们：

1. **控制面状态机和模型草稿纸搅在一起。** 让 Agent 通过改 `LOOP.md` 或脚本元数据来推进轮次，模型只要漏写一个字段或格式稍微歪掉，整个状态机就坏。
2. **平行调度器互抢资源。** 在 Agent Team 和 Workflow 旁边多出一套 `Loop` 引擎，两套调度器抢同一份 Git worktree，锁和审批入口各管各的。
3. **没有熔断的僵尸循环。** 外部环境坏掉时，没有连续失败熔断的定时循环可以一宿对着坏分支空转，或者卡死在僵尸锁上没人知道。
4. **返工过程查不清账。** 重试裹在脚本循环里，事后回答不了最基本的审计问题：一共返工了几轮？第一轮改了什么 diff、为什么被打回？哪一轮是人批准追加的？

## 二、核心切分：前向图永远无环，重新进入的是「执行记录」

删掉 `Loop` 引擎后，我没有给工作流 DSL 放开任意成环，而是把内层探索和外层流转切开：
- **节点内部**：保留完整的内层 Agent Loop，让 Agent 自由读代码、跑命令、看报错。
- **节点外部**：用**严格无环的声明式 DAG**（`packages/workflow`）加 **SQLite 持久化执行账本**控制流转。前向图 `topoSort` 遇到环直接抛 `GraphCycleError`。

那怎么表达「验收不通过 → 打回重修」？做法写在 [ADR 0042](../adr/0042-workflow-rework-as-new-attempts.md) 里：**被重新进入的是执行账本里的新尝试行，而不是图拓扑。**

一条 `kind: "rework"` 返工边在引擎里按四条硬规则运转：

1. **解析期强制带预算，不写直接报错。** 返工边必须指向前向可达的上游节点（`descendantsOf(def, edge.to).has(edge.from)`），并且必须声明 `budget: { maxAttempts, onExhausted: "fail" | "human" }`。无预算的环在保存定义时就被拦掉。
2. **追加尝试行，旧下游标失效而不覆写。** 验收节点触发返工边后，目标节点连同它后面所有旧的下游记录标为 `superseded`（原样保留用于审计），再追加新的 `workflow_node_run` 尝试行，把 `{ attempt, rework: { from, reason } }` 结构化塞进下一轮提示词。
3. **无内存循环状态，进程崩了重启直接续跑。** `deriveRework()` 完全从 SQLite 里的历史行推导出当前返工轮数和失效集。
4. **预算耗尽自动落成人工门（`${nodeId}#budget`）。** 超过 `maxAttempts + granted` 后，配 `"fail"` 就干净终止；配 `"human"` 就把历次 diff 和打回理由推给人工收件箱，由人点 `grant`（追加 1 轮）或 `reject`（终止）。

## 三、让外层控制面稳下来的四个工程细节

除了无环返工模型，真正让无人值守流程不翻车的，是下面四处克制的细节：

1. **用 13 个算子的 JSON-Logic 子集做条件路由，拒绝 `eval()`。** 边条件只允许 `var`、`==`、`!=`、`>`、`>=`、`<=`、`in`、`and`、`or`、`not`、三参 `if`、`!!` 这 13 个白名单算子；节点完成瞬间求值并冻结进 `routed_to`，之后不再重算。
2. **Maker / Checker 共用一份隔离 Git worktree。** 以前每个节点各自拉一份 worktree，验收节点根本看不到修复节点刚改的代码；现在同一次工作流执行共用 1 份隔离 worktree，修复与验收各自保持独立上下文窗口，避免自己审自己，也不用给 Agent 强开 `yolo` 绕过权限检查。
3. **并行波次与串行落库分开。** 同一波就绪节点经 `Promise.allSettled` 并发执行来降耗时，但结果按确定顺序串行落库，不扰动持久化事实顺序，支持 `join: "any"` 与 `join: "all"`。
4. **脚本沙箱与定时 3 次熔断。** 确定性 `script` 节点默认关闭，开启后跑在断网、禁读 `.env` 与 `dataDir` 的沙箱里；定时触发器内置连续失败 3 次自动熔断，坏掉的任务自动停跑并告警。

下面是一份通过 `@chengchenccc/workflow` `parseWorkflow()` 校验的「夜间修 CI + 独立验收 + 预算打回 + 人工终审」定义片段（保留核心边与预算结构）：

```json
{
  "id": "nightly-ci-triage-and-fix",
  "triggers": [{ "type": "cron", "cron": "0 3 * * *", "enabled": true }],
  "concurrencyPolicy": "forbid",
  "edges": [
    { "from": "start", "to": "fix_failure" },
    { "from": "fix_failure", "to": "verify_fix" },
    {
      "from": "verify_fix",
      "to": "fix_failure",
      "kind": "rework",
      "when": { "==": [{ "var": "passed" }, false] },
      "budget": { "maxAttempts": 2, "onExhausted": "human" }
    },
    {
      "from": "verify_fix",
      "to": "human_signoff",
      "when": { "==": [{ "var": "passed" }, true] }
    },
    {
      "from": "human_signoff",
      "to": "fix_failure",
      "kind": "rework",
      "when": { "==": [{ "var": "decision" }, "revise"] },
      "budget": { "maxAttempts": 3, "onExhausted": "human" }
    }
  ]
}
```

## 四、这套方案的边界在哪

把所有事都硬塞进声明式 DAG 同样是错的。这套无环工作流只适合**路径定型、验收清楚的 Closed Loop**：
- 一次性排查或交互式重构，留在单终端内层 Agent Loop 里更快；
- 目标还模糊、需要边查边改方向的探索任务，应该留在 Open Loop（对话式协调）里跑，等跑顺了两三回再沉淀成工作流（详见姊妹篇 [Open Loop 与 Closed Loop](../workflow-vs-super-agent/)）。

另外，这套引擎目前仍跑在单机 SQLite 上，靠 `BEGIN IMMEDIATE` 做并发防重；如果你的团队需要跨多台机器水平扩展成千上万个并发流程，底层执行调度和持久化就需要换成分布式队列与数据库，但「前向无环 + 强制预算返工 + 只追加尝试账本」这套领域模型依然可以直接复用。

---

**延伸阅读与源码：**
- 姊妹篇：[Open Loop 与 Closed Loop：从 Loop Engineering 看 Workflow 和 Super Agent 的边界](../workflow-vs-super-agent/)
- 相关决策：[ADR 0025（早期 Loop 教训）](../adr/0025-loop-workflow-first-execution.md) · [ADR 0042（返工即新尝试）](../adr/0042-workflow-rework-as-new-attempts.md) · [ADR 0045（并行波次与汇合）](../adr/0045-parallel-waves-and-all-join.md)
- 文档：[工作流指南](../../docs/zh/workflows/) · [Workflow 架构说明](../architecture/workflow.md)
