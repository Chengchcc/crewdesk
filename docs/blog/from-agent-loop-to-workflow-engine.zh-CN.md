---
title: 从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」
description: 内层 Agent Loop 擅长探索，Loop Engineering 指明了「设计提示词之外的外层控制系统」；但 CrewDesk 在亲手建过又删掉独立 Loop 子系统（ADR 0025）后，最终选择用「无环声明式 DAG + 显式预算返工 + 共享 Worktree + 统一人工门」承接一切团队级循环。
date: 2026-12-01
tags: Workflow 引擎, Loop Engineering, Agent Loop, 架构设计, CrewDesk
image: screenshots/workflow-loop-architecture-zh.svg
---

# 从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」

所有 Coding Agent 的内核，剥开包装几乎都是同一段五行代码：

```text
while (模型发出 tool_call):
  result = execute(tool_call)
  messages.push(result)
```

这层**内层 Agent Loop**（比如 `oma` 里的 `createOmaSession()`，或者 Claude Code / `pi` 里的回合循环）在人机交互式探索里极好用：丢给它一个仓库和一条报错，它会自己 grep、读代码、改补丁、跑测试，直到报错消失。

但只要你试图让 Agent **无人值守、跨小时、可重复地替团队干活**——比如每晚自动修 CI、定时依赖巡检、写代码加独立验收、或者长篇连载流水线——单靠内层 Agent Loop 很快就会撞墙。**Loop Engineering** 正是从这堵墙长出来的思路；而 [CrewDesk](https://github.com/Chengchcc/crewdesk) 走过一段弯路——**亲手建了一套独立 `Loop` 子系统，又亲手把它整套删掉**——最终收敛到一个更干净的原语：**节点内保留 Agent Loop，节点外用「无环声明式工作流 + 预算返工」控场**。

![CrewDesk 从 Agent Loop 与 Loop Engineering 到无环声明式工作流引擎架构图：内层 Agent Loop、预算返工边、SQLite 追加尝试账本、合成人工预算门与共享 Worktree 底座](../screenshots/workflow-loop-architecture-zh.svg)

## 一、内层 Agent Loop 撞上的四堵墙

内层 Agent Loop 优化的是**单个上下文窗口内的局部探索**。一旦拉长成重复执行的团队流程，四个结构性问题会同时暴露：

1. **没有外部预算上限，容易失控烧 Token。** 碰到一条偶发失败的测试，内层循环可以连跑三四十步工具调用；几轮压缩之后最初目标被稀释，Agent 甚至会顺手改弱断言来“让测试通过”。
2. **自己写、自己验的盲区。** 同一个上下文窗口刚写完补丁，再让它“审查有没有问题”，它会沿着刚才的思维惯性点头放行。
3. **没有可持久化的暂停点。** 凌晨三点跑到一个高风险迁移或需要业务拍板的分支时，内存里的 `while` 循环没法优雅地停下来、等你在手机上点完确认、跨进程重启再接着跑。
4. **重试账本是糊的。** 跑完（或中途崩掉）只剩一长串原始对话日志，系统回答不了最基本的审计问题：*一共返工了几轮？第一轮为什么被打回？谁批准了第三轮继续烧额度？*

## 二、Loop Engineering 做对了什么——以及我们删掉独立 `Loop` 引擎的教训

以 Peter Steinberger、Boris Cherny、Cobus Greyling 和 Addy Osmani 为代表推动的 **Loop Engineering**，说透了一件关键的事：**杠杆已经不在“写一条更聪明的提示词”，而在“设计一套持续驱动 Agent 干活的外层控制系统”。**

它拆出来的六个积木非常扎实：

| Loop Engineering 核心积木 | 在外层控制系统里的职责 |
|---|---|
| **定时调度（Scheduling）** | 按周期触发巡检与分拣 |
| **隔离 Worktree** | 把修改锁在分支里，不碰 `main`、不互相踩踏 |
| **持久化 Skill** | 把团队规范固化到对话之外 |
| **外部连接器（MCP）** | 按边界接入真实代码库、工单与工具 |
| **Maker / Checker 分离** | 干活的 Agent 和独立验收的 Agent 分开 |
| **持久化状态（`STATE.md` / Git）** | 在单次会话之外维护长期状态 |

早期的 CrewDesk 其实照着这套思路，认认真真写过一整套独立的 **`Loop` 子系统**（`LOOP.md`、`loopStep`、`loop-generator` / `loop-verifier`、`.workflows/loop.js` meta 回写，记录在 [ADR 0025](../adr/0025-loop-workflow-first-execution.md)）。

但跑了一段时间之后，**我们把整个 `Loop` 子系统删掉了。**

真正在生产里跑循环，踩中了四个反复发作的痛点：

1. **文件 Meta 回写极其脆弱。** 让外层 Agent 靠写文件去更新 `LOOP.md` 或脚本里的元数据，等于把**控制面状态机**和**模型草稿纸**搅在一起，模型少写一个字段或格式稍歪，整个状态机就坏。
2. **平行概念膨胀。** 在 `Agent Team` 和 `Workflow` 旁边再维护一套独立 `Loop` 引擎，直接违背了 CrewDesk 最核心的「最小本体」原则：两套调度器抢同一份 Git worktree、各自维护一套锁和审批入口。
3. **静默僵尸循环。** 没有连续失败熔断、没有统一收件箱的 cron 循环，要么一宿对着同一个坏分支反复空转，要么卡死在僵尸锁上没人知道。
4. **返工过程不可审计。** 把重试包在一层脚本 `while` 里，账本里看不到每一轮分别产出了什么 diff、为什么被打回、哪次是人放行的。

踩完这些坑我们才想明白：**Loop Engineering 提炼的积木全是对的，错的是用“外层裸 `while` 循环”来承载它们。**

## 三、CrewDesk 的核心决策：图永远无环，重新进入的是「执行」（ADR 0042）

CrewDesk 没有给工作流 DSL 放开任意成环，也没有另起炉灶维护第二套 Loop 引擎，而是沿一条清晰边界切开：

- **节点内部**：完整保留 **内层 Agent Loop**（通过 ACP 驱动 `oma` / Claude Code / `pi` / `omp`），让 Agent 自由读代码、跑命令、看报错、改文件。
- **节点外部**：由**严格无环的声明式 DAG**（纯领域包 `packages/workflow`）+ **SQLite 持久化执行账本**（`apps/backend/src/features/workflow`）掌控全局流转。

最关键的设计写在 [ADR 0042：返工是新的尝试，不是环](../adr/0042-workflow-rework-as-new-attempts.md) 里：

> **前向图严格保持无环（`topoSort` 遇环直接抛 `GraphCycleError`）。被重新进入的是「执行记录」（追加新的 `workflow_node_run` 尝试行），而不是「图拓扑」。**

一条 `kind: "rework"` 返工边在引擎里是这样落地的：

1. **解析期硬校验。** 返工边必须严格指向前向可达的上游节点（`descendantsOf(def, edge.to).has(edge.from)`），并且**强制声明预算** `budget: { maxAttempts, onExhausted: "fail" | "human" }`。不写预算的返工边连解析都过不了，从源头消灭无限循环。
2. **追加尝试行 + 下游整体失效。** 当验收节点触发返工边时，目标节点连同它后面的所有下游旧行都会被标为 `superseded`（历史原样保留，绝不覆盖），然后追加新的 `workflow_node_run` 尝试行，并把 `{ attempt, rework: { from, reason } }` 作为结构化上下文注入下一轮提示词。
3. **零隐藏循环状态，重启直接续跑。** `deriveRework()` 完全从 SQLite 里的 `workflow_node_run` 历史行推导待执行的返工，不需要额外内存状态；进程崩在半路，重启后轮数、打回原因和下游失效集原封不动。
4. **预算耗尽自动落成合成人工门（`${nodeId}#budget`）。** 当尝试次数超过 `maxAttempts + granted`：
   - `onExhausted: "fail"`：带着总轮数和最后一次失败原因干净终止；
   - `onExhausted: "human"`：在 `/api/attention`（Web 收件箱 + 飞书）自动挂出一张预算审批卡——人看完历次尝试的 diff 和打回理由，显式点 **`grant`（追加 1 轮）** 或 **`reject`（终止）**。

没有无预算的环，没有被覆盖的脏历史，也没有凌晨三点悄悄烧光额度的失控脚本。

## 四、Loop Engineering 的每一块积木，如何落在 CrewDesk 统一底座上

| Loop Engineering 需求 | CrewDesk 工作流引擎的实现 |
|---|---|
| **无 `eval()` 的确定性条件路由** | **13 个算子白名单的 JSON-Logic 子集**（`var`、`==`、`!=`、`>`、`>=`、`<=`、`<`、`in`、`and`、`or`、`not`、三参 `if`、`!!`）；未知算子解析期直接报错。出边在节点完成瞬间求值并**冻结进 `routed_to`**，后续永不重算。 |
| **可控的确定性脚本探针** | `script` 节点**默认关闭**（需显式开启 `WORKFLOW_SCRIPTS_ENABLED`），运行在 `@chengchenccc/sandbox`（断网 `noNetwork: true`、禁止读取 `.env` 与 `dataDir`），并支持保存前通过 `POST /api/workflow-definitions/test-script` 先沙箱试跑验证。 |
| **真并行与确定性汇合** | 按 [ADR 0045](../adr/0045-parallel-waves-and-all-join.md)，`computeNext()` 产出的同波就绪节点通过 `Promise.allSettled` 并发执行，结果按波次顺序串行落库（并发只降耗时，不扰动持久事实顺序）；节点支持 `join: "any"`（默认）或 `join: "all"`。 |
| **Maker / Checker 共享隔离工作区** | 按 [ADR 0084](../adr/0084-workflow-as-pa-managed-team-sop.md)，带代码仓库的工作流执行只创建 **1 条共享 `Requirement` 和 1 份 Git worktree**；`fix_failure → verify_fix` 挂在同一份代码树上交接，不再为每个节点新建孤儿 worktree，也不再硬编码 `yolo` 绕过权限护栏。 |
| **能力池动态路由与原子并发锁** | `agent` 节点既可指定固定 `agentId`，也可声明 `capability` 由 `recallWorkers` 从能力池择优分派；`concurrencyPolicy`（`"forbid"` / `"per_requirement"` / `"allow"`）在 SQLite `BEGIN IMMEDIATE` 事务内原子防重。 |
| **带熔断的无人值守定时触发** | `Bun.cron` 监听 `<dataDir>/workflows` 目录，单飞调度并内置**连续失败 3 次自动熔断**（`TRIGGER_CONSECUTIVE_FAILURE_LIMIT = 3`），坏掉的定时任务自动停摆并向房间 / PA 发告警。 |
| **Git 留痕与 PA 分级治理** | `<dataDir>/workflows/` 本身是一个本地 Git 仓库，支持查看 `/history` 与一键 `/revert`。前台 PA 调 `workflow_save` 保存纯声明式 SOP（仅 `start`/`agent`/`human`/`end`）可直接落盘生效；只要新增或修改了 `script` 代码或 `cron` 触发器，自动转为持久化 **Proposal** 等人审核采纳。 |

## 五、把一条经典 Loop Engineering 流程编译成可运行的 Workflow

以最典型的「每晚自动修 CI + 独立验收 + 预算打回 + 人类终审」为例。在 CrewDesk 里，整条闭环就是一份声明式 `*.workflow.json`：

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

*(这份 JSON 已直接通过 `@chengchenccc/workflow` 的 `parseWorkflow()` 校验。因为包含 `cron` 触发器，如果由前台 PA 调用 `workflow_save` 生成，CrewDesk 会自动先落成一条待审批 Proposal，等你点头后才会激活定时调度。)*

凌晨三点触发时，不需要你写一行胶水脚本：

- `concurrencyPolicy: "forbid"` 保证连续两晚的任务绝不会撞车；
- `fix_failure` 与 `verify_fix` 落在**同一份共享 Git worktree**、却拥有完全独立的上下文窗口（真正的 Maker / Checker 隔离）；
- 验收没过，第二轮带着具体 `failureReason` 自动返工；两轮还过不了，流程稳稳停在 `fix_failure#budget`，早上打开 `/today` 或飞书就能决定是否追加额度；
- 万一连续三晚因为外部环境故障全军覆没，熔断器自动拉闸并给房间发告警，不再整周空转烧钱。

## 六、什么时候该用哪一层？（同一棵会话树上的三档控制）

工作流不是银弹，把所有事都塞进 DAG 反而会把自己绑死。本质上，**Workflow 和 Super Agent 是 Loop Engineering 的两种形态**——前者面向收敛的固定流程（修 Bug / 巡检 / SOP），后者面向发散的探索流程（调研 / 排障 / 方案权衡）；因为真实任务中途经常跨越这条边界，[ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 把两者放进了**同一棵宿主会话树与同一份共享 Worktree**（手动驾驶 ↔ L3 自动驾驶）：

| 场景 | 该用 CrewDesk 哪一层 | 原因 |
|---|---|---|
| **一次性写代码 / 排查 Bug** | **内层 Agent Loop**（`oma` CLI / TUI） | 高频交互探索，你本人就在现场掌舵。 |
| **目标还不清晰的多人协作** | **手动驾驶：前台 PA + `dispatch`** | 临时拆解与调研；PA 帮你挡住中间噪音，按需分派 Worker。 |
| **沉淀下来的团队 SOP / 定时闭环** | **L3 自动驾驶：声明式 Workflow 引擎** | 挂在同一宿主 PA 会话树上，带返工预算、0-Token 合成脚本工具调用、独立验收门、崩溃续跑与连败 3 次熔断。 |

Loop Engineering 给行业点破了一个方向：别再靠手写提示词硬扛，去设计驱动 Agent 持续运转的控制系统。CrewDesk 在此基础上再往前走了一步：**想让外层循环真正可靠、可审计、不失控，最好的办法反而是把任意成环逐出图拓扑——让内层 Loop 留在节点里探索，让外层流转变成「无环 DAG + 显式预算返工 + 统一账本与收件箱」。**

---

**延伸阅读：**
- [Workflow 还是 Super Agent？同一棵会话树上的「手动驾驶」与「L3 自动驾驶」](../workflow-vs-super-agent/) —— ADR 0086 如何把 PA 派发与工作流彻底合一
- [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/) —— 前台 PA 如何与声明式 Workflow SOP 分工互补
- [聊聊 `oma`：CrewDesk 背后的独立 Coding Agent 运行时](../oma-coding-agent-runtime/) —— 每个 `agent` 节点内部跑的那层 Agent Loop 是怎么设计的
- [用 CrewDesk 写长篇小说实战](../writing-a-novel-with-crewdesk/) —— 带 3 次返工预算、活体 Git Wiki 与「美术设定」Worker 的真实生产工作流
- [工作流使用指南](../../docs/zh/workflows/) 与 [Workflow 引擎架构文档](../architecture/workflow.md) —— `packages/workflow` 与 `features/workflow` 的完整工程规格
