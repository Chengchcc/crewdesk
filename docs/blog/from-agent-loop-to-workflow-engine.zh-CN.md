---
title: 从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」
description: 内层 Agent Loop 擅长探索，Loop Engineering 指出关键在设计提示词之外的外层控制系统。CrewDesk 建过又删掉独立 Loop 子系统（ADR 0025）后，最终用「无环声明式 DAG + 预算返工 + 共享 Worktree + 统一人工门」承接团队级循环。
date: 2026-12-01
tags: Workflow 引擎, Loop Engineering, Agent Loop, 架构设计, CrewDesk
image: screenshots/workflow-loop-architecture-zh.svg
---

# 从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」

Coding Agent 的内核剥开包装，大多是同一段五行代码：

```text
while (模型发出 tool_call):
  result = execute(tool_call)
  messages.push(result)
```

这层**内层 Agent Loop**（比如 `oma` 里的 `createOmaSession()`，或 Claude Code、`pi` 里的回合循环）在人机交互探索时顺手得很：丢给它一个仓库和一条报错，它会自己 grep、读代码、改补丁、跑测试，直到报错消失。

但只要想让 Agent 无人值守、跨小时、反复替团队干活（比如每晚自动修 CI、定时依赖巡检、写代码加独立验收，或长篇连载流水线），单靠内层 Agent Loop 很快会出问题。**Loop Engineering** 就是为了解决这个痛点。做 [CrewDesk](https://github.com/Chengchcc/crewdesk) 时，我绕过一段弯路：建过一套独立的 `Loop` 子系统，后来又整套删掉，最后收敛到一个更干净的切分：**节点内留 Agent Loop，节点外用「无环声明式工作流 + 预算返工」控场**。

![CrewDesk 从 Agent Loop 与 Loop Engineering 到无环声明式工作流引擎架构图：内层 Agent Loop、预算返工边、SQLite 追加尝试账本、合成人工预算门与共享 Worktree 底座](../screenshots/workflow-loop-architecture-zh.svg)

## 一、内层 Agent Loop 绕不开的四个问题

内层 Agent Loop 优化的是**单个上下文窗口内的局部探索**。拉长成重复执行的团队流程后，四个结构性问题会同时冒出来：

1. **没有外部预算上限，容易失控烧 Token。** 碰到偶发失败的测试，内层循环可能连跑三四十步工具调用；几轮压缩后最初目标淡化，Agent 甚至会顺手改弱断言来凑个通过。
2. **自己写、自己验的盲区。** 同一个上下文窗口刚写完补丁，再让它检查有没有毛病，大概率会顺着刚才的思路放行。
3. **没有可持久化的暂停点。** 凌晨三点跑到高风险迁移或需要业务拍板的分支时，内存里的 `while` 循环没法停下来、等人在手机上点确认、跨进程重启再接着跑。
4. **重试过程没法审计。** 跑完或中途崩掉，只剩一长串原始对话日志，回答不了最基本的问题：一共返工了几轮？第一轮为什么被打回？谁批准第三轮继续花额度？

## 二、Loop Engineering 做对了什么，以及删掉独立 `Loop` 引擎的教训

Peter Steinberger、Boris Cherny、Cobus Greyling 和 Addy Osmani 等人讨论的 **Loop Engineering**，说透了一件事：杠杆不在写一条更聪明的提示词，而在设计一套持续驱动 Agent 干活的外层控制系统。

它拆出来的六个部件很扎实：

| Loop Engineering 核心部件 | 在外层控制系统里的职责 |
|---|---|
| **定时调度（Scheduling）** | 按周期触发巡检与分拣 |
| **隔离 Worktree** | 把修改锁在分支里，不碰 `main`、不互相覆盖 |
| **持久化 Skill** | 把团队规范固化到对话之外 |
| **外部连接器（MCP）** | 按边界接入真实代码库、工单与工具 |
| **Maker / Checker 分离** | 干活的 Agent 和独立验收的 Agent 分开 |
| **持久化状态（`STATE.md` / Git）** | 在单次会话之外维护长期状态 |

早期的 CrewDesk 照着这套思路，写过一整套独立的 **`Loop` 子系统**（`LOOP.md`、`loopStep`、`loop-generator`、`loop-verifier`、`.workflows/loop.js` meta 回写，记在 [ADR 0025](../adr/0025-loop-workflow-first-execution.md)）。

跑了一阵子，**我把整个 `Loop` 子系统删掉了。**

真放到生产里跑循环，反复碰上四个问题：

1. **文件 Meta 回写很脆弱。** 让外层 Agent 靠写文件更新 `LOOP.md` 或脚本里的元数据，等于把控制面状态机和模型草稿纸混在一起；模型少写一个字段或格式偏一点，状态机就坏。
2. **平行概念膨胀。** 在 `Agent Team` 和 `Workflow` 旁边另维护一套 `Loop` 引擎，违背了最小本体原则：两套调度器抢同一份 Git worktree，各管各的锁和审批入口。
3. **僵尸循环没人管。** 缺连续失败熔断、缺统一收件箱的 cron 循环，要么一宿对着同一个坏分支空转，要么卡在僵尸锁上没人发现。
4. **返工历史查不清。** 把重试裹在一层脚本 `while` 里，账本里看不清每一轮产出了什么 diff、为什么被打回、哪次是人放行的。

踩完这些坑我才想明白：**Loop Engineering 拆出的部件都对，错在用外层裸 `while` 循环去扛它们。**

## 三、CrewDesk 的做法：图永远无环，重进的是「执行」（ADR 0042）

CrewDesk 没有给工作流 DSL 放开任意成环，也没有另起炉灶维护第二套 Loop 引擎，而是划清一道界线：

- **节点内部**：完整保留 **内层 Agent Loop**（经 ACP 驱动 `oma`、Claude Code、`pi`、`omp`），让 Agent 自由读代码、跑命令、看报错、改文件。
- **节点外部**：由**严格无环的声明式 DAG**（纯领域包 `packages/workflow`）加 **SQLite 持久化执行账本**（`apps/backend/src/features/workflow`）控制流转。

核心规则写在 [ADR 0042：返工是新的尝试，不是环](../adr/0042-workflow-rework-as-new-attempts.md)：

> **前向图保持无环（`topoSort` 遇环直接抛 `GraphCycleError`）。重新进入的是「执行记录」（追加新的 `workflow_node_run` 尝试行），而不是「图拓扑」。**

一条 `kind: "rework"` 返工边在引擎里按四步运转：

1. **解析期校验。** 返工边必须指向前向可达的上游节点（`descendantsOf(def, edge.to).has(edge.from)`），且**必须声明预算** `budget: { maxAttempts, onExhausted: "fail" | "human" }`。没写预算连解析都过不了，从源头杜绝死循环。
2. **追加尝试行，下游标失效。** 验收节点触发返工边后，目标节点连同后面的下游旧行都标成 `superseded`（历史原样留存，不覆盖），再追加新的 `workflow_node_run` 尝试行，把 `{ attempt, rework: { from, reason } }` 注入下一轮提示词。
3. **无隐藏循环状态，重启直接续跑。** `deriveRework()` 直接从 SQLite 的 `workflow_node_run` 历史行推导待执行的返工，不靠内存状态；进程中途崩掉，重启后轮数、打回理由和下游失效集原封不动。
4. **预算耗尽自动转成合成人工门（`${nodeId}#budget`）。** 尝试次数超过 `maxAttempts + granted` 时：
   - `onExhausted: "fail"`：带上总轮数和末次失败原因干净终止；
   - `onExhausted: "human"`：在 `/api/attention`（Web 收件箱与飞书）挂出预算审批卡，人看完历次 diff 和打回理由，再选 **`grant`（追加 1 轮）** 或 **`reject`（终止）**。

没有无预算的环，没有被覆写的历史，也没有半夜悄悄烧光额度的失控脚本。

## 四、Loop Engineering 各部件如何落在 CrewDesk 上

| Loop Engineering 需求 | CrewDesk 工作流引擎的实现 |
|---|---|
| **无 `eval()` 的确定性条件路由** | **13 个算子白名单的 JSON-Logic 子集**（`var`、`==`、`!=`、`>`、`>=`、`<=`、`<`、`in`、`and`、`or`、`not`、三参 `if`、`!!`），未知算子解析期直接报错。出边在节点完成时求值并冻结进 `routed_to`，之后不再重算。 |
| **受控脚本探针** | `script` 节点**默认关闭**（需显式开启 `WORKFLOW_SCRIPTS_ENABLED`），跑在 `@chengchenccc/sandbox`（断网 `noNetwork: true`，禁读 `.env` 与 `dataDir`），保存前可先走 `POST /api/workflow-definitions/test-script` 沙箱试跑。 |
| **真并行与确定性汇合** | 按 [ADR 0045](../adr/0045-parallel-waves-and-all-join.md)，`computeNext()` 产出的同波就绪节点经 `Promise.allSettled` 并发执行，结果按波次顺序串行落库（并发降耗时，不打乱持久化顺序）；节点支持 `join: "any"`（默认）或 `join: "all"`。 |
| **Maker / Checker 共享工作区** | 按 [ADR 0084](../adr/0084-workflow-as-pa-managed-team-sop.md)，带代码仓库的工作流执行只建 **1 条共享 `Requirement` 和 1 份 Git worktree**；`fix_failure → verify_fix` 在同一份代码树上交接，不再为每个节点另建孤儿 worktree，也不再硬编码 `yolo` 绕过权限检查。 |
| **能力池动态路由与原子并发锁** | `agent` 节点可指定固定 `agentId`，也可声明 `capability` 由 `recallWorkers` 从能力池挑选；`concurrencyPolicy`（`"forbid"`、`"per_requirement"`、`"allow"`）在 SQLite `BEGIN IMMEDIATE` 事务内原子防重。 |
| **带熔断的无人值守定时触发** | `Bun.cron` 监听 `<dataDir>/workflows` 目录，单飞调度，内置**连续失败 3 次自动熔断**（`TRIGGER_CONSECUTIVE_FAILURE_LIMIT = 3`），坏掉的定时任务自动停跑并向房间或 PA 发告警。 |
| **Git 留痕与 PA 分级治理** | `<dataDir>/workflows/` 本身是本地 Git 仓库，支持看 `/history` 和一键 `/revert`。前台 PA 调 `workflow_save` 保存纯声明式 SOP（仅 `start`、`agent`、`human`、`end`）直接落盘生效；新增或修改了 `script` 代码或 `cron` 触发器，则自动转为 **Proposal** 等人审核。 |

## 五、把一条典型 Loop Engineering 流程写成可运行的 Workflow

以「每晚自动修 CI + 独立验收 + 预算打回 + 人类终审」为例。在 CrewDesk 里，整条流程是一份声明式 `*.workflow.json`：

```json
{
  "version": 1,
  "id": "nightly-ci-triage-and-fix",
  "meta": {
    "name": "Nightly CI Triage & Budgeted Fix",
    "description": "把 Loop Engineering 编译成 CrewDesk 无环工作流：定时触发、能力池分派修复、独立验收、有预算返工与人类终审。",
    "tags": ["loop-engineering", "ci", "maker-checker"]
  },
  "triggers": [
    { "type": "cron", "cron": "0 3 * * *", "enabled": true }
  ],
  "concurrencyPolicy": "forbid",
  "input": [
    { "key": "branch", "type": "string", "default": "master" }
  ],
  "nodes": [
    { "id": "start", "type": "start" },
    {
      "id": "fix_failure",
      "type": "agent",
      "capability": "coding",
      "prompt": "Inspect the latest test/typecheck failures on branch {{branch}}. If rework feedback is attached from verify_fix, address the exact failing checks without weakening assertions. Return JSON with summary and changedFiles.",
      "outputSchema": {
        "type": "object",
        "required": ["summary", "changedFiles"],
        "properties": {
          "summary": { "type": "string" },
          "changedFiles": { "type": "array", "items": { "type": "string" } }
        }
      }
    },
    {
      "id": "verify_fix",
      "type": "agent",
      "capability": "review",
      "prompt": "In the same shared worktree, run typecheck, lint, and tests independently. Never trust prior claims without fresh command output. Return strict JSON: { passed, evidence, failureReason }.",
      "outputSchema": {
        "type": "object",
        "required": ["passed", "evidence", "failureReason"],
        "properties": {
          "passed": { "type": "boolean" },
          "evidence": { "type": "string" },
          "failureReason": { "type": "string" }
        }
      }
    },
    {
      "id": "human_signoff",
      "type": "human",
      "question": "夜间修复已通过独立验收。请决定：批准回流 PR 摘要、带批注打回重修，或暂存搁置。",
      "form": {
        "decision": {
          "type": "enum",
          "label": "终审决定",
          "options": ["approve", "revise", "hold"],
          "required": true
        },
        "notes": { "type": "textarea", "label": "审阅批注（选填）" }
      }
    },
    { "id": "done", "type": "end", "status": "success" },
    { "id": "held", "type": "end", "status": "held" }
  ],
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
    },
    {
      "from": "human_signoff",
      "to": "done",
      "when": { "==": [{ "var": "decision" }, "approve"] }
    },
    {
      "from": "human_signoff",
      "to": "held",
      "when": { "==": [{ "var": "decision" }, "hold"] }
    }
  ]
}
```

*(这份 JSON 已通过 `@chengchenccc/workflow` 的 `parseWorkflow()` 校验。由于带 `cron` 触发器，如果由前台 PA 调 `workflow_save` 生成，CrewDesk 会先生成一条待审批 Proposal，等人点采纳再启用定时调度。)*

凌晨三点触发时，不用另写胶水脚本：

- `concurrencyPolicy: "forbid"` 保证连续两晚的任务不撞车；
- `fix_failure` 与 `verify_fix` 共用**同一份 Git worktree**，各自保持独立上下文窗口（Maker / Checker 隔离）；
- 验收没过，第二轮带着具体 `failureReason` 自动返工；两轮还过不了，流程停在 `fix_failure#budget`，早上打开 `/today` 或飞书再决定要不要加一轮额度；
- 要是因外部环境故障连败三晚，熔断器自动停跑并向房间告警，免得整周空转。

## 六、什么时候用哪一层（同一棵会话树上的三档控制）

把所有事都塞进 DAG 反而会束手束脚。Workflow 面向收敛的固定流程（修 Bug、巡检、SOP），Super Agent 面向发散的探索流程（调研、排障、方案权衡）；因为真实任务中途常会跨过这条边界，[ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 把两者放进了同一棵宿主会话树与同一份共享 Worktree（手动驾驶 ↔ L3 自动驾驶）：

| 场景 | 该用 CrewDesk 哪一层 | 原因 |
|---|---|---|
| **一次性写代码或排查 Bug** | **内层 Agent Loop**（`oma` CLI / TUI） | 高频交互探索，人就在现场。 |
| **目标还不清晰的多人协作** | **手动驾驶：前台 PA + `dispatch`** | 临时拆解与调研；PA 挡掉中间噪音，按需分派 Worker。 |
| **定型后的团队 SOP 与定时闭环** | **L3 自动驾驶：声明式 Workflow 引擎** | 挂在同一宿主 PA 会话树上，带返工预算、0-Token 合成脚本工具调用、独立验收门、崩溃续跑与连败 3 次熔断。 |

Loop Engineering 指出的方向很清楚：别再只靠提示词硬扛，去设计驱动 Agent 持续运转的控制系统。CrewDesk 在此基础上把任意成环拿出了图拓扑：内层 Loop 留在节点里探索，外层流转交给「无环 DAG + 显式预算返工 + 统一账本与收件箱」。

---

**延伸阅读：**
- [Workflow 还是 Super Agent？同一棵会话树上的「手动驾驶」与「L3 自动驾驶」](../workflow-vs-super-agent/)：ADR 0086 如何统一 PA 派发与工作流
- [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/)：前台 PA 与声明式 Workflow SOP 如何分工
- [拆解 `oma`：安全沙箱、权限分类、上下文压缩，以及和 `pi` 相比怎么样](../oma-coding-agent-runtime/)：每个 `agent` 节点内部运行的内层 Agent Loop
- [用 CrewDesk 写长篇小说实战](../writing-a-novel-with-crewdesk/)：带 3 次返工预算、Git Wiki 设定集与「美术设定」Worker 的实际工作流
- [工作流使用指南](../../docs/zh/workflows/) 与 [Workflow 引擎架构文档](../architecture/workflow.md)：`packages/workflow` 与 `features/workflow` 的完整规格
