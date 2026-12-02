---
title: Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上
description: Workflow 和 Super Agent 是 Loop Engineering 的两种形态：前者面向路径固定的收敛流程（修 Bug、巡检），后者面向边干边调的发散流程（调研、架构权衡），两者常在同一任务中途切换。本文结合 CrewDesk ADR 0086 说明如何把它们放进同一棵父子会话树。
date: 2026-12-02
tags: 架构设计, Workflow, Super Agent, Loop Engineering, ADR 0086, CrewDesk
image: screenshots/workflow-vs-super-agent-zh.svg
---

# Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上

做 AI Agent 工程化，常会碰到一个争论：

> 到底该用确定性的 Workflow DAG（Dify、n8n、静态 LangGraph）来编排，还是交给自主规划、动态派单的 Super Agent？

把这两者当成非此即彼的对立面，看偏了。**Workflow 和 Super Agent 都是 Loop Engineering（循环工程）的形态，差别在流程是收敛还是发散：**

- **Workflow 对应收敛型循环**：适合路径固定、验收明确的活，比如修 Bug、夜间 CI 巡检、PR 写审闭环、小说章节流水线。这里看重 0 Token 确定性路由、返工预算和定时熔断。
- **Super Agent 对应发散型循环**：适合目标开放、边查边调方向的活，比如技术调研、疑难排障、架构权衡。下一步派谁、深挖哪条线索，取决于上一步刚查出什么，需要前台控制面动态拍板，并替人挡掉中间噪音。

更现实的情况是，**两者的边界常在同一个任务中途切换**：

- 前半段用**发散型循环**（Super Agent）查清线上 Bug 根因，后半段马上变成标准的**收敛型修复验收流程**（Workflow）；
- 反过来，一条**收敛型工作流**停在人工审批门前，人临时改主意（比如「先别发第 10 章，回头改一下第 3 章的伏笔」），流程立刻要切回**发散型探索**（Super Agent），调顺后再回到固定流程。

但多数产品的做法，是在**对话控制台**旁边另挂一个**工作流画布**：两套历史记录、两套工作区、两个审批收件箱，一旦跨过边界，只能靠人手动搬上下文。

早期 [CrewDesk](https://github.com/Chengchcc/crewdesk) 也踩过这个坑，直到 [ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 把这两种形态放进**同一棵父子会话树**。

![CrewDesk ADR 0086：手动驾驶（前台 PA 自主派发）与 L3 自动驾驶（Workflow DAG）共用同一宿主会话、同一 Requirement 与同一份 Git Worktree](../screenshots/workflow-vs-super-agent-zh.svg)

## 一、ADR 0086 之前，Workflow 与 Super Agent 之间的三处割裂

即便在 [ADR 0084](../adr/0084-workflow-as-pa-managed-team-sop.md) 里，前台 PA 已经能管理 Workflow，代码节点也共用了同一份 Git Worktree，架构里仍留着三处明显的割裂：

1. **Workflow 节点丢失父子会话结构。** PA 调 `dispatch` 派出的 Worker 子会话挂在主会话下面（`parentConversationId`）；而 Workflow 拉起的节点房间（`workflow:<execId>:<nodeId>`）的 `parentConversationId` 是 `null`，在 `/chat` 侧边栏和团队 Token 统计里完全看不见。
2. **`script` 节点游离在会话账本之外。** 0 Token 的沙箱脚本跑完只在 `workflow_node_run` 表里存了 JSON，既不出现在宿主会话时间线，也不进 PA 上下文。PA 压根不知道脚本刚核验过什么。
3. **人工门前改方向后，没法把控制权交回 PA。** 人停在 `waiting_human` 门前想调整大方向，静态 DAG 只能按预设边走，没法带着共享 Worktree、已有 Worker 子会话和现场记录平滑切回 PA 自主处理。

根源只有一个：我早先下意识把 **Workflow** 和 **Super Agent** 当成了两套平行的编排概念。而在真实协作里，它们只是同一套会话底座上的两档自动化程度。

## 二、统一模型：同一棵会话树上的「手动驾驶」与「L3 自动驾驶」

[ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 的核心决定很直接：

> **所有团队协作都落在同一棵「宿主 PA 会话 → Worker 子会话」树上。PA 自主 `dispatch` 是手动驾驶，Workflow DAG 是挂在这条宿主会话上的「L3 自动驾驶剧本」。**

开辅助驾驶时，打开或接管 L3 不需要下车换车。底盘（宿主会话账本）、工作区（共享 Requirement 与 Git Worktree）和成员都还是同一套，变的只是「下一步由人或 PA 临场决定，还是按确定性流程自动推进」。

具体拆成四项机制（区分 **Phase 1 已落地** 与 **Phase 2 / 3 规划中**）：

### 机制 1：唯一 `hostConversationId` 与同构父子会话树（Phase 1 · 已落地）

Workflow 启动时，`resolveExecutionOwnership()` 按固定优先级确定唯一宿主 PA 会话：

```text
1. 触发入参 conversationId
2. workflow.notifyConversationId
3. 同 projectId 最新根会话
4. 全站最新根会话
```

之后，Workflow 拉起的每个 Worker 节点都写入 `parentConversationId = hostConversationId`，并向宿主会话写入一条与 PA `dispatch` 同构的 `dispatchTo: { conversationId }` 跳转卡（`trigger: false`，不额外唤醒 PA 消耗 Token）。

会话复用语义也一一对齐：
- Workflow `sessionMode: "per_execution"` 等价于 PA `dispatch(reuse: false)`
- Workflow `sessionMode: "shared"` 等价于 PA `dispatch(reuse: true)`

从此在 `/chat` 侧边栏和团队统计里，Workflow 不再是后台黑盒，而是和手动派单同构的一棵父子会话树。

### 机制 2：`script` 节点 = 宿主会话里的 0-Token 合成工具调用（Phase 1 · 已落地）

怎样让确定性脚本融入 Super Agent 上下文，又不花一轮 LLM 调用去复述结果？

沙箱 `script` 节点跑完后（包括可选的 `publish` 步骤），后端直接调 `recordSyntheticToolCall()` 向宿主 PA 会话账本追加一对标准消息：

1. `role: "assistant"`：`tool_use` block（`name: "workflow_script:<nodeId>"` 与结构化入参）
2. `role: "tool"`：配对的 `tool_result` block（结构化输出 JSON 与 `is_error` 状态）

这个改动一次解决四件事：
- **零模型开销**：不建 Agent Run，不消耗 Token。
- **Web 端直接复用现有渲染**：`session-model.ts` 在 `orphanTurns` 里把这对消息自动配成标准可折叠工具卡片，不必为脚本另写前端组件。
- **飞书静默不打扰**：因为不含 `markdown` 正文，Lark `quiet` 模式下不会发消息通知。
- **PA 接管时自带上下文**：下次 PA 在这个宿主会话里被唤醒，前面脚本跑了什么参数、返回了什么结果，已经以原生 `tool_use / tool_result` 形式在上下文里。

### 机制 3：人工门偏航接管（`handoff_to_pa`）与任意节点恢复（Phase 2 · 规划中）

有了 Phase 1 把子会话和脚本结果都收进同一棵宿主会话树，Phase 2 就能顺手接住剧本外的临时变向：

- 流程停在 `waiting_human`、预算耗尽门（`#budget`）或节点失败时，人除了点表单选项，可以直接选 **`handoff_to_pa`**（或在宿主会话、飞书群直接发指令）。
- Workflow 进入 `handed_off` 终态，**保留共享 Requirement、Git Worktree、所有 Worker 子会话与合成脚本记录**，把现场交回宿主 PA 接管。
- PA 带团队把方向调顺后，调 `workflow_run(workflowId, startNodeId, requirementId)` 即可从任意节点切回 L3 自动驾驶。

### 机制 4：中间节点交付保护（Phase 3 · 规划中）

流程声明了 `publish` 交付节点时，引擎层对中间 `agent` 节点默认禁用 `project_push`，防止未过终审的草稿提前推上主干。

## 三、三种路线对比

| 维度 | 纯 Workflow（Dify / n8n / 静态 DAG） | 纯 Super Agent（自由对话路由） | CrewDesk 单一会话树（ADR 0086） |
|---|---|---|---|
| **第 50 次重复执行稳定性** | 高（确定性路由与预算） | 较脆弱（反复花 Token 决策，易漏步骤） | **高**（L3 自动驾驶 0 编排 Token 稳定推进） |
| **审批门前临时变向** | 卡住（只能走预设边） | 强（自然语言随时转向） | **强**（同会话树、同 Worktree 接管，Phase 2） |
| **确定性胶水脚本** | 支持，但对话 Agent 看不见 | 必须放进一次 LLM 回合里跑 | **0-Token 合成 `tool_use`/`tool_result`**，界面与 PA 都可见 |
| **返工审计与崩溃续跑** | 视实现而定，成环容易覆写历史 | 只有一长串对话日志 | **追加尝试行账本** + 预算返工 + 重启续跑 |
| **运维与心智负担** | 两套系统、两套收件箱 | 单对话，缺定时 SOP 与熔断 | **单 SQLite 账本、单一 `/chat` 树、统一 `/api/attention`** |

## 四、实际使用节奏：不用在第一天二选一

把 Workflow 和 Super Agent 放进同一棵树，最大的省心之处在于开工第一天不用纠结「这活该建 Workflow 还是找 PA 聊」：

1. **第 1–2 次（手动驾驶）：** 直接找前台 PA 聊，澄清需求、派 Worker 在隔离工作区试错，把容易出岔子的环节摸清。
2. **第 3 次起（切入 L3 自动驾驶）：** 流程稳定后，让 PA 调 `workflow_save` 沉淀成 SOP（纯声明式 SOP 直接写入 `<dataDir>/workflows/` 的 Git 历史生效；含 `script` 或 `cron` 则转成 Proposal 卡片等你核验采纳）。
3. **碰到意外（随时接管）：** 因为跑的始终是同一条宿主会话、同一条 Requirement 和同一份 Git Worktree，从流水线切回 PA 临场决策，不用推倒重来。

---

**CrewDesk 架构与实战系列：**
- [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/)：前台无执行权限的 PA 注意力防火墙与单机架构
- [从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」](../from-agent-loop-to-workflow-engine/)：删掉独立 Loop 子系统（ADR 0025）后改用无环 DAG 与预算返工（ADR 0042 / 0045 / 0084）
- [拆解 `oma`：安全沙箱、权限分类、上下文压缩，以及和 `pi` 相比怎么样](../oma-coding-agent-runtime/)：每个 Worker 节点内部运行的内层 Coding Agent 运行时
- [用 CrewDesk 写长篇小说实战](../writing-a-novel-with-crewdesk/)：已连载至 10 / 18 章的《气泡常量》多 Agent 写作与视觉设定流水线
- [ADR 0086 原文](../adr/0086-unify-workflow-and-pa-dispatch.md) · [工作流使用指南](../../docs/zh/workflows/)
