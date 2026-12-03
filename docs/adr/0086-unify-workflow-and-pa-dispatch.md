# ADR 0086: Loop Engineering 统一 — Super Agent（发散循环）与 Workflow（收敛循环）共享同一账本

- **状态**：Accepted（2026-12-02 全量落地）
- **日期**：2026-12-02
- **相关**：[设计哲学](../architecture/design-philosophy.md)、[ADR 0042](./0042-workflow-rework-as-new-attempts.md)（返工与预算门）、[ADR 0070](./0070-dispatch-opens-a-child-conversation.md)（派发即开子会话）、[ADR 0077](./0077-requirement-owns-the-workspace.md)（需求拥有工作区）、[ADR 0084](./0084-workflow-as-pa-managed-team-sop.md)（Workflow 共享工作区与能力池）

## 背景与第一性原理

Workflow DAG 与 Super Agent（PA 自主 `dispatch`）本质上是 **Loop Engineering 的两种控制形态**，跑在同一个底座（`Conversation 账本 + Requirement 工作区`）上，唯一区别是**下一跳由谁决策**：

- **Super Agent Loop（发散型循环）**：控制权在 LLM，适合高不确定性任务（调研、排障定根因、聊卷纲、临时改方向）；
- **Workflow Loop（收敛型循环）**：控制权在确定性 DAG 状态机，0-token 流转、带返工预算与人工门，适合重复性产线（修已知 Bug、单章生产、夜间巡检、发布交付）。

真实任务在「发散 ↔ 收敛」之间频繁穿越，因此二者绝不应是两套平行产品，而必须共享同一条账本与工作区，并同时支持 **0-Worker 单 Super Agent** 与 **N-Worker Agent Team**。

## 核心决策

### 决策 1：同 Agent 原地落账本，异 Agent 挂父子会话树

每次 Workflow 执行解析唯一的宿主父会话 `hostConversationId`（`触发 conversationId → workflow.notifyConversationId → 同 projectId 主会话`；无绑定的纯系统 cron 保持独立，不污染业务房）：

- **`node.agentId === hostConv.agentId`（单 Super Agent / 无 Worker）**：直接复用 `hostConversationId` 执行普通一轮 Run，不开子会话、不写自派发注记，全流程落在同一条连贯账本里；
- **`node.agentId !== hostConv.agentId`（多 Agent Team）**：在 `hostConversationId` 下创建/复用子会话（`parentConversationId = hostConversationId`），宿主账本落一条同构的 `dispatchTo` 跳转卡，`listConversations` 与 `UsagePanel` 自动纳入父子嵌套与团队总账；
- `sessionMode: "per_execution"` vs `"shared"` 分别对应每次执行开新子房与复用同名子房。

### 决策 2：`script` 节点 = 宿主账本里的 0-token 合成工具调用

- `script` 节点完成后，通过 `recordSyntheticToolCall()` 向宿主账本写入配对的 `assistant(tool_use: workflow_script:<nodeId>)` + `tool(tool_result)`，**不创建 Agent Run、消耗 0 Token**；
- Web 时间线自动渲染为可折叠工具卡，Lark `quiet` 模式零打扰；当宿主 Agent 下次被唤醒时上下文里天然可见脚本输入输出；且支持原生 `forkConversation` / `toolResultOverrides`。

### 决策 3：收敛 → 发散（`human` 节点 = 宿主账本里的 `ask` 卡片 + `handoffToAgent`）

- 停在 `human` 门时，除了在 Workflow 执行页填写表单，AHP 投影也会将宿主会话名下 pending 的 `workflow_pending_human` 映射为宿主聊天时间线里的标准交互卡片，并绕过 `quiet` 推达绑定飞书群；
- 提供显式的 **「交回 Agent 接管（`handoffToAgent`）」**：将 Workflow 优雅收口为 `status: "custom", exit: "handed_off"`，保留共享 Requirement、Worktree 与所有子会话，并携带当前节点现场与用户指令直接唤醒宿主 Agent 接手自由对话与自主 `dispatch`。

### 决策 4：发散 → 再收敛（真正的 Workflow Execution Replay）

- `WorkflowExecutionService.replayExecution({ sourceExecutionId, fromNodeId, inputOverrides?, modelOverride? })` 创建新执行，拷贝 `fromNodeId` 上游所有已完成的 `workflow_node_run` 记录（跳过昂贵前置步骤），从 `fromNodeId` 继续驱动整条下游 DAG；
- 同步开放 HTTP 接口 `POST /api/workflow-executions/:id/replay`、PA 工具 `workflow_run(replayFromExecutionId, fromNodeId)` 以及 Web 执行页每个节点上的「从此节点重放」入口。

### 决策 5：创建/保存时语义校验 + Web 编辑器对齐

- `parseWorkflow()` 拒绝边条件 `when` 里的裸 `var` 路径（必须为 `store.<key>` 或 `<nodeId>.output.<field>`）；
- `PUT /api/workflow-definitions/:workflowId` 与 `workflow_save` 统一执行语义校验；
- Web 编辑器补齐顶层 `sessionMode`、`notifyConversationId`、`concurrencyPolicy`，节点级 `repo`、`script.publish`、角色分组（Worker 子会话 / 宿主 Agent 原地执行），以及边条件字段快捷填充。
