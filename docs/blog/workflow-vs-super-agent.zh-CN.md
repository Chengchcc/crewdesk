---
title: Open Loop 与 Closed Loop：从 Loop Engineering 看 Workflow 和 Super Agent 的边界
description: 从一篇关于 Loop Engineering 的文章出发，拆解如何把人反复指挥 Agent 的过程改成围绕目标自主验证与修正的循环；对比 Open Loop（Super Agent）与 Closed Loop（Workflow）的边界、与 LLM Wiki 知识管理的结合点，以及验收之外必须补上的预算与审批护栏。
date: 2026-12-02
tags: Loop Engineering, Workflow, Super Agent, Open Loop, Closed Loop
image: screenshots/workflow-vs-super-agent-zh.svg
---

# Open Loop 与 Closed Loop：从 Loop Engineering 看 Workflow 和 Super Agent 的边界

上一篇写完 [LLM Wiki 与 Agent 知识管理](../llm-wiki-vs-rag-memory/) 后，我正好读到一篇讲 **Loop Engineering** 的文章。两份材料摆在一起看，很多之前零散的体感突然连上了：如果说上一篇讨论的是「知识如何在使用中持续完善」，这篇解决的则是「任务如何在执行中持续验证、修正并收口」。

它顺带回答了一个工程里反复吵不清的问题：**做多 Agent 系统，到底该上确定性的 Workflow，还是用自主规划的 Super Agent？**

顺着文章的框架看下来，Workflow 和 Super Agent 本来就不该当成两个对立阵营，它们对应的正是 Loop Engineering 里的两种循环形态：**Closed Loop（有界交付）** 与 **Open Loop（开放探索）**。

![Open Loop（Super Agent）与 Closed Loop（Workflow）在 Loop Engineering 中的协作架构：目标、探索、执行、验证、外部状态与预算/人工护栏](../screenshots/workflow-vs-super-agent-zh.svg)

## 一、Loop Engineering 要解决什么问题

日常用 Coding Agent，大部分人其实还在手动推着它走：

```text
人写 Prompt -> Agent 执行 -> 人检查 -> 人补充要求 -> Agent 再执行
```

写代码和跑命令确实交给了 Agent，但「检查结果、判断差距、决定下一步、发起下一轮」依然压在人身上。同时盯三四个任务，注意力很快被打碎。

Loop Engineering 的核心主张很直接：**把「检查与接续」也放进循环里**，让 Agent 根据上一步的执行结果判断离目标还差多少，自己生成下一轮动作（self-prompting）。人的职责从盯过程退回到三件事：**定目标、划边界、做关键决策**。

一个能跑起来的完整循环，基本沿着这条链条走：

```text
目标 -> Discovery -> Plan -> Execute -> Verify -> 达标交付 / 未达标继续迭代
```

拆开看，决定这套循环能不能真正转起来的关键部件只有两样，外加复杂任务时的一个收口角色：

1. **验收决定什么时候停。** 模糊目标必须翻译成具体条件。比如补测试任务，验收可以写死为「指定测试全绿、类型检查通过、已有测试无新增失败」。未达标时，把具体报错交回下一轮，而不是空泛地说「再改好一点」。
2. **外部 Memory 保证下一轮接得上。** 进度、失败教训、下一步待办不能只挂在单轮对话上下文里，必须落到外部文件或结构化状态中；下一轮启动时读取这些记录，避免原地重复或漏掉约束。
3. **复杂任务需要 Orchestrator 收口。** 当任务要拆给多个 Agent 时，需要总控负责拆解、派发、汇总结果、组织验收，并更新跨轮次状态。并行执行只是可选手段，**统一收口**才是总控最核心的职责。

## 二、Open Loop 与 Closed Loop：为什么 Workflow 和 Super Agent 只是两种循环

文章把自动循环清晰分成两类，对应工程里最常见的两种任务形态：

| 对比项 | Open Loop（偏 Super Agent） | Closed Loop（偏 Workflow） |
|---|---|---|
| 目标 | 开放，过程中继续寻找方向 | 明确、有边界 |
| 下一步 | Agent 自主发现 | 围绕既定目标推进 |
| 停止条件 | 较模糊，需要外部预算限制 | 达到验收条件即停 |
| 成本 | 难预估 | 相对容易控制 |
| 适用任务 | 探索机会、技术调研、发现问题 | 修复 Bug、补测试、固定 SOP 交付 |

文章里的两个案例把这种差别衬托得很清楚：

- **给工具库补测试（Closed Loop）**：先扫描覆盖缺口，按模块拆任务，写测试并顺手修 Bug，跑测试与类型检查；失败就带着报错继续修，全绿即交付。
- **网店长期增长（Open / 周期性循环）**：总控读取上一周期写回的 `next_steps`，安排 Agent 找选题、做引流工具、准备营销素材，最后汇总结果并更新下周期的 `next_steps`。这里没有「测试全绿」这样的终点，只能人为定出每轮产出要求、运行周期和权限边界。文章也很诚实地承认，选题排序这类判断只能当参考，不能把 Agent 当最终裁决者，发邮件等高风险动作仍应保留人工审核。

落地顺序也有一条很实用的建议：**先从小规模 Closed Loop 开始**，把验收和外部状态跑顺，再逐步扩大探索范围、引入多 Agent 编排和定时触发。

## 三、和上一篇「知识管理」讨论的真正交汇点

把这篇 Loop Engineering 和上一篇 [LLM Wiki 知识管理](../llm-wiki-vs-rag-memory/) 放在一起看，两者的关系立刻清楚了：

- 上一篇关注：**知识**如何在真实使用中被验证、补充和重构；
- 这一篇关注：**任务**如何在执行中被验证、修正并完成。

两者最直接的交汇点是**外部 Memory**。但这里有一个很容易踩坑的混淆：**记下了任务进度和失败教训，不等于沉淀出了可靠的领域知识。** 临时任务日志里满是特定分支、偶发报错和试错过程；真要把经验提炼成团队可复用的知识，仍然要补齐来源链接、保留完整适用语境，并经过实际使用或人的检查，否则只会污染后续任务。

更深一层的呼应，落在**验收能力**上。上一篇提到，同行尝试让 Agent 带着目标自评、重写知识页，却发现模型很难自行判断知识「已经足够好」。这正好解释了 Loop Engineering 为什么反复强调工具级验收：
- **能交给测试、类型检查、Lint 等工具客观判断的任务**，更容易放进 Closed Loop 自动迭代；
- **依赖业务与领域判断的任务**（比如合规解释、架构权衡、营销选题），模型自己判不准「够不够好」，短期仍绕不开人的反馈。

## 四、阅读时需要守住的工程边界：有客观验收，也不等于一定收敛

原文章里有一个倾向值得保持警惕：它把「验收客观」与「稳定收敛、成本可控」绑得有点太紧。

实际写过自动修复循环的人都知道，**明确的验收条件只能让失败可见、让停止条件清楚，但既不能保证 Agent 一定修得好，也不能保证成本有上界。** 测试本身还可能覆盖不足，模型偶尔也会为了过检去改弱断言，或者卡在同一个报错里连续烧掉几十轮 Token。

因此，在真实工程里落地 Loop Engineering，除了验收条件，必须从代码层补齐三道硬护栏。下面这几段来自我在 [CrewDesk](https://github.com/Chengchcc/crewdesk) 里的实际实现，思路可以独立复用：

### 1. 返工边必须带预算上限与人工退出门

早期我写过基于文件回写的 `while` 循环，结果一旦卡住，凌晨三点能对着坏分支空转一宿。后来我改成了「前向图严格无环 + 显式返工边（`kind: "rework"`）」，**在解析期强制要求每条返工边声明预算**，不写预算连校验都过不了：

```json
{
  "from": "verify_fix",
  "to": "fix_failure",
  "kind": "rework",
  "when": { "==": [{ "var": "passed" }, false] },
  "budget": { "maxAttempts": 2, "onExhausted": "human" }
}
```

尝试次数耗尽后，如果配了 `onExhausted: "fail"` 就带着末次报错直接停；如果配了 `"human"`，就挂起并把历次尝试的 diff 和失败原因推到人工收件箱，由人决定追加一轮额度还是终止。定时触发器同时配连续失败 3 次自动熔断，防止外部环境故障时整周空转。

### 2. 外部状态存成追加账本，不覆盖历史尝试

把状态写进覆盖式的 Markdown 文件，进程崩在半路或多次返工后，很难追查「第一轮改了什么、为什么被打回、哪次是人放行的」。

更稳的做法是把每轮执行记成 SQLite 里**只追加的尝试行**（旧尝试标成 `superseded`，不覆盖），同一任务内的修复节点与独立验收节点共用同一份隔离 Git worktree。进程重启时，状态机直接从历史行重新推导当前轮数和打回理由，不依赖易丢的内存循环状态。

### 3. Open Loop 与 Closed Loop 共用同一棵会话树，允许中途换挡

现实里的任务很少从头到尾纯属 Open 或纯属 Closed：
- 往往前半段是 **Open Loop**（和前台 Super Agent 聊需求、派人调研查根因），查清之后立刻转入标准 **Closed Loop**（修代码 → 跑测试 → 独立验收 → 人工终审）；
- 反过来，**Closed Loop** 停在审批门或预算门前，人临时决定改方向，又需要切回 **Open Loop** 临场探索，调顺后再接回固定流程。

如果把对话控制台和工作流画布做成两套孤立系统，一旦中途换挡，只能靠人手动搬上下文。我在 CrewDesk 里通过 [ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 把两者放进了**同一棵父子会话树与同一份共享 Git worktree**：
- 前台 PA 自主 `dispatch` 对应 Open Loop（手动驾驶）；
- Workflow DAG 挂在同一宿主会话上运行，拉起的每个 Worker 子会话都设 `parentConversationId = hostConversationId`，确定性脚本节点跑完直接向宿主账本写一对 0 Token 的合成 `tool_use` / `tool_result` 消息，这样无论界面查看还是中途切回 PA 接管，上下文和代码现场都是连续的。

## 五、小结

Loop Engineering 真正有价值的地方，不是让 Agent 永不停歇地自己跑下去，而是把「靠人反复催促」替换成**有可靠验收、有持久化外部状态、有预算与审批护栏的任务迭代框架**：

- 目标明确、能用工具客观验收的活，先做成小步 **Closed Loop**（Workflow），用预算返工和熔断守住成本底线；
- 方向未明、需要边查边调的活，留在 **Open Loop**（Super Agent），人负责定方向和拍板；
- 两者共享同一套工作区与会话状态，随时允许在中途切换；而任务里跑出来的教训，只有补齐来源与适用语境、经人或后续任务验证后，才适合沉淀进长期 Wiki。

---

**延伸阅读与源码参考：**
- 姊妹篇：[LLM Wiki 与 Agent 知识管理：保留适用语境、使用中纠错，以及召回与维护的边界](../llm-wiki-vs-rag-memory/)
- 演进实录：[从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」](../from-agent-loop-to-workflow-engine/)
- 相关决策记录：[ADR 0042（返工即新尝试）](../adr/0042-workflow-rework-as-new-attempts.md) · [ADR 0084（共享 Worktree 工作流）](../adr/0084-workflow-as-pa-managed-team-sop.md) · [ADR 0086（统一 PA 与 Workflow 会话树）](../adr/0086-unify-workflow-and-pa-dispatch.md)
