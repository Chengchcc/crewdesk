---
title: Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上
description: Workflow 和 Super Agent 不是对立阵营，而是 Loop Engineering 的两种形态——前者面向收敛的固定流程（修 Bug / 巡检），后者面向发散的探索流程（调研 / 架构权衡），两者边界随时会在同一任务中途切换。这篇结合 CrewDesk ADR 0086 拆解如何把它们统一到同一棵父子会话树上。
date: 2026-12-02
tags: 架构设计, Workflow, Super Agent, Loop Engineering, ADR 0086, CrewDesk
image: screenshots/workflow-vs-super-agent-zh.svg
---

# Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上

做 AI Agent 工程化的团队，几乎都会撞上同一个争论：

> **「到底该用确定性的 Workflow DAG（Dify / n8n / 静态 LangGraph）来编排，还是交给一个自主规划、动态派单的 Super Agent？」**

把它们当成二选一的对立面，其实看歪了本质。**Workflow 和 Super Agent 根本不是两个物种，而是同一件事——Loop Engineering（循环工程）——的两种形态：**

- **Workflow 是「收敛型循环」**：针对路径固定、验收明确的流程，比如修 Bug、夜间 CI 巡检、PR 写审闭环、小说章节流水线。你需要的是 0 Token 确定性路由、硬返工预算和定时熔断。
- **Super Agent 是「发散型循环」**：针对开放、探索、边干边改方向的流程，比如技术调研、疑难排障、架构权衡。下一步该派谁、该深挖哪条线索，取决于上一步刚刚发现了什么，必须由前台控制面动态拍板并替人挡住噪音。

更重要的是，**两者的边界从来不是完全隔离的——它会在同一个任务中途自然切换：**

- 一个**发散型调研循环**（Super Agent）帮团队查清了线上 Bug 的根因，后半段立刻变成一条标准的**收敛型修复验收流程**（Workflow）；
- 反过来，一条**收敛型工作流**停在人工审批门前，人突然决定偏离剧本（比如「先别发第 10 章，回头改一下第 3 章的伏笔」），流程立刻需要切回**发散型探索**（Super Agent），调顺后再回到固定轨道。

但市面上绝大多数产品的做法，是在**对话控制台**旁边硬焊一个**工作流画布**：两套历史记录、两套工作区、两个审批收件箱，一旦跨越边界就只能人工搬运上下文。

早期的 [CrewDesk](https://github.com/Chengchcc/crewdesk) 同样踩过这个分裂的坑，直到 [ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 把 Loop Engineering 的这两种形态彻底收束到**同一棵父子会话树**上。

![CrewDesk ADR 0086：手动驾驶（前台 PA 自主派发）与 L3 自动驾驶（Workflow DAG）共用同一宿主会话、同一 Requirement 与同一份 Git Worktree](../screenshots/workflow-vs-super-agent-zh.svg)

## 一、ADR 0086 之前，Workflow 与 Super Agent 之间的三道裂缝

即便我们在 [ADR 0084](../adr/0084-workflow-as-pa-managed-team-sop.md) 里已经让前台 PA 能管理 Workflow、让代码节点共享同一份 Git Worktree，架构里仍然留着三处明显暴露「平行本体」的裂缝：

1. **Workflow 节点丢失父子会话树结构。** PA 调 `dispatch` 派出的 Worker 子会话天然挂在主会话下面（`parentConversationId`）；但 Workflow 拉起的节点房间（`workflow:<execId>:<nodeId>`）却是个 `parentConversationId = null` 的孤儿房间，在 `/chat` 侧边栏导航和团队 Token 用量聚合里完全隐身。
2. **`script` 节点游离在会话账本之外。** 0 Token 的沙箱脚本跑完只在 `workflow_node_run` 表里留下 JSON，既不会出现在宿主会话时间线里，也不会进入 PA 的模型上下文——PA 压根不知道脚本刚刚核验了什么。
3. **HITL 偏航后没法把方向盘交回 PA。** 人停在 `waiting_human` 门前一旦想改大方向，静态 DAG 只能按预设边走，没法带着共享 Worktree、已有 Worker 子会话和当前现场平滑切回 PA 自主决策。

这三道裂缝的根源只有一个：我们下意识把 **Workflow** 和 **Super Agent** 当成了两套平行的编排概念，而在真实协作里，它们其实是**同一件事在不同自动化程度下的两档驾驶模式**。

## 二、统一心智模型：同一棵会话树上的「手动驾驶」与「L3 自动驾驶」

[ADR 0086](../adr/0086-unify-workflow-and-pa-dispatch.md) 用一句话钉死了整个设计：

> **所有团队协作都长在同一棵「宿主 PA 会话 → Worker 子会话」树上。PA 自主 `dispatch` 是手动驾驶，Workflow DAG 只是挂在这条宿主会话上的「L3 自动驾驶剧本」。**

就像在高速上开辅助驾驶：你打开或接管 L3 自动驾驶时，不需要下车换另一辆车。底盘（宿主会话账本）、后备箱（共享 Requirement 与 Git Worktree）和乘客（团队成员）全都是同一套，切换的只是「**下一步由人/PA 临场决定，还是按确定性剧本自动推进**」。

具体落在四项机制上（明确区分 **Phase 1 已落地** 与 **Phase 2 / 3 演进路线**）：

### 机制 1：唯一 `hostConversationId` 与同构父子会话树（Phase 1 · 已落地）

每次 Workflow 启动时，`resolveExecutionOwnership()` 按固定优先级锁定唯一宿主 PA 会话：

```text
1. 触发入参 conversationId
2. workflow.notifyConversationId
3. 同 projectId 最新根会话
4. 全站最新根会话
```

此后，Workflow 拉起的每个 Worker 节点都会写入 `parentConversationId = hostConversationId`，并向宿主会话写入一条与 PA `dispatch` 同构的 `dispatchTo: { conversationId }` 进展跳转卡（`trigger: false`，绝不额外唤醒 PA 烧 Token）。

连会话复用语义也做到了 1:1 对齐：
- Workflow `sessionMode: "per_execution"` === PA `dispatch(reuse: false)`
- Workflow `sessionMode: "shared"` === PA `dispatch(reuse: true)`

从此在 `/chat` 侧边栏和团队统计里，Workflow 不再是藏在后台的黑盒，而是和你手动派单完全同构的一棵父子会话树。

### 机制 2：`script` 节点 = 宿主会话里的 0-Token 合成工具调用（Phase 1 · 已落地）

怎样让确定性脚本真正融入 Super Agent 的对话上下文，又**不浪费一轮 LLM 调用去复述结果**？

当任意沙箱 `script` 节点执行完毕（包括可选的 `publish` 交付步骤），后端直接调 `recordSyntheticToolCall()` 向宿主 PA 会话账本追加一对标准消息：

1. `role: "assistant"`：`tool_use` block（`name: "workflow_script:<nodeId>"` 与结构化入参）
2. `role: "tool"`：配对的 `tool_result` block（结构化输出 JSON + `is_error` 状态）

这一个小设计同时吃下四重红利：
- **真正 0 Token、不建 Agent Run**：零模型开销。
- **Web 端原生渲染**：`session-model.ts` 在 `orphanTurns` 里把这对合成消息自动配对成标准可折叠工具调用卡，不需要为脚本另写一套前端组件。
- **飞书静默零打扰**：因为不含 `markdown` 文本，Lark `quiet` 模式下不会叮咚轰炸手机。
- **PA 接管时天然有记忆**：下次 PA 在这个宿主房间被唤醒时，前面脚本跑了什么参数、返回了什么结果，已经以原生 `tool_use / tool_result` 形式躺在它的上下文里。

### 机制 3：HITL 偏航平滑接管（`handoff_to_pa`）与任意节点恢复（Phase 2 · 规划中）

有了 Phase 1 把所有子会话和脚本结果都收进同一棵宿主会话树，Phase 2 就能干净地解决“剧本外突发变向”：

- 当流程停在 `waiting_human`、预算耗尽门（`#budget`）或节点失败时，人除了点固定表单选项，可以直接选 **`handoff_to_pa`**（或在宿主会话 / 飞书群直接发自然语言指令）。
- Workflow 进入 `handed_off` 终态，**完整保留共享 Requirement、Git Worktree、所有 Worker 子会话与合成脚本历史**，把现场直接交回宿主 PA 自主接管。
- PA 带着团队把方向调顺之后，调用 `workflow_run(workflowId, startNodeId, requirementId)` 就能从任意节点重新切回 L3 自动驾驶。

### 机制 4：中间节点交付保护（Phase 3 · 规划中）

当流水线显式声明了 `publish` 交付节点时，引擎层对中间 `agent` 节点默认禁用 `project_push`，从代码层杜绝未过终审门的草稿提前推送主干。

## 三、三种路线硬对比

| 维度 | 纯 Workflow（Dify / n8n / 静态 DAG） | 纯 Super Agent（自由对话路由） | CrewDesk 单一会话树（ADR 0086） |
|---|---|---|---|
| **第 50 次重复执行稳定性** | 高——确定性路由与硬预算 | 脆弱——重复花 Token 决策，易漏步骤 | **高**——L3 自动驾驶 0 编排 Token 稳定推进 |
| **审批门前临时变向** | 卡死——只能走预设枚举边 | 强——自然语言随时转向 | **强**——同会话树、同 Worktree 平滑接管（Phase 2） |
| **确定性胶水脚本** | 支持，但对对话 Agent 不可见 | 必须裹在一次 LLM 回合里执行 | **0-Token 合成 `tool_use`/`tool_result`**，UI 与 PA 双可见 |
| **返工审计与崩溃续跑** | 视实现而定，成环往往糊掉历史 | 只有一长串原始对话日志 | **追加尝试行账本** + 预算返工 + 重启自动续跑 |
| **运维与心智负担** | 两套系统、两套收件箱 | 单对话，缺定时 SOP 与熔断保障 | **单 SQLite 账本、单一 `/chat` 树、统一 `/api/attention`** |

## 四、团队真实落地节奏：不需要在第一天二选一

把 Workflow 和 Super Agent 装进同一棵树，最大的解放是**你永远不用在开工第一天就纠结“这活该建 Workflow 还是找 PA 聊”**：

1. **第 1–2 次（手动驾驶）：** 直接找前台 PA 聊，澄清需求、派发 Worker 在隔离工作区试错，把真正容易踩坑的环节跑明白。
2. **第 3 次起（切入 L3 自动驾驶）：** 流程稳定后，直接让 PA 调 `workflow_save` 沉淀成团队 SOP（纯声明式 SOP 直接提交进 `<dataDir>/workflows/` 的 Git 历史生效；含 `script` 或 `cron` 则自动转 Proposal 卡片等你核验采纳）。
3. **碰到剧本外意外（随时抢回方向盘）：** 因为跑的始终是同一条宿主会话、同一条 Requirement 和同一份 Git Worktree，从确定性流水线切回 PA 临场决策，不再是推倒重来，只是顺手换一档。

---

**CrewDesk 架构与实战系列全览：**
- [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/) —— 前台物理零执行权限的 PA 注意力防火墙与单机架构
- [从 Agent Loop 到 Loop Engineering：为什么 CrewDesk 把循环拆成「无环工作流 + 预算返工」](../from-agent-loop-to-workflow-engine/) —— 为什么我们删掉了独立 Loop 子系统（ADR 0025），改用无环 DAG + 预算返工（ADR 0042 / 0045 / 0084）
- [拆解 `oma`：安全沙箱、权限分类、上下文压缩，以及和 `pi` 相比怎么样](../oma-coding-agent-runtime/) —— 跑在每个 Worker 节点内部的内层 Coding Agent 运行时
- [用 CrewDesk 写长篇小说实战](../writing-a-novel-with-crewdesk/) —— 已真实连载至 10 / 18 章的《气泡常量》多 Agent 写作 + 视觉设定流水线
- [ADR 0086 原文](../adr/0086-unify-workflow-and-pa-dispatch.md) · [工作流使用指南](../../docs/zh/workflows/)
