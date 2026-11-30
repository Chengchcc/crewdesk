---
title: Today 与对话控制台
description: 注意力优先的 Today 收件箱（/today）与 AI-Native 对话控制台（/chat）——支持 @ Cite 统一资源引用、图片粘贴持久化、内嵌 HTML 预览、Rewind/Replay 调参工作台与一键评测反馈。
---

# Today 与对话控制台

> **语言：** [English](./chat.md) · **简体中文**

**Today 收件箱（`/today`）** 与 **工作会话（`/chat`）** 是面向注意力管理设计的日常指挥台——所有繁重的代码修改和命令执行都在隔离 Worker 子会话中运行，主界面只聚焦需要你拍板的决策与可核验的交付物。

## Today 收件箱（`/today`）—— 注意力分诊台

`/today` 聚合全团队真正需要人类介入的事项，免去来回切换标签页：

- **Needs your decision（待你拍板）**：汇总所有会话和工作流中挂起的审批门禁、Workflow 人工确认节点与升级的 Ask 提问。
- **Active goals（进行中事项）**：展示已追踪的活跃 Requirement 及关联 Worker 进展。
- **Recent work sessions（近期会话）**：带实时运行态指示灯，一键回到活跃或刚完成的 PA 对话。
- **Team（团队花名册）**：一眼掌握 PA 与各 Worker 的启用和执行状态。

![Today 收件箱](../screenshots/today.png)

## 工作会话（`/chat`）—— AI-Native 对话台

每条主会话默认由 **超级助理（PA）** 接待。前端通过 Agent Host Protocol WebSocket（`/ws/ahp`）实时流式同步后端唯一的 SQLite `conversation_ledger`。

![对话控制台](../screenshots/chat.png)

### 单轮响应结构

1. **流式前置提示与实时轨迹**：发出消息后立即显示思考态指示，工具调用与推理过程在正文上方流式展开，结算时平滑收敛不抖动。
2. **可折叠 `ReasoningTrace`**：已结算轮次将思考链与工具调用折叠为语义摘要（如 *Explored 3 items · 3 steps*），点击即可展开每步的 `INPUT` 与 `OUTPUT`。
3. **派单子树（Dispatch Tree）**：PA 派发 Worker 后，消息下方附带紧凑执行树，点击直达对应 Worker 子会话与运行记录。
4. **行内资源胶囊与实时视觉预览**：正文中的 7 类领域资源 URI（`artifacts://`、`requirements://`、`wiki://`、`workflows://`、`projects://`、`chats://`、`agents://`）自动渲染为紧凑可点击胶囊；HTML/SVG/图片产物直接内嵌沙箱实时预览（详见 [产物系统与实时预览](./artifacts.zh-CN.md)）。
5. **持久化 Ask 问答卡**：已回答的交互式提问刷新后仍锚定在对应上下文位置，对话脉络不断裂（详见 [审批门禁与 Ask 问答](./approvals.zh-CN.md)）。

### `@ Cite` 资源选择器与图片附件

底部输入栏原生支持 AI-Native 上下文引用：

- **`@ Cite` 统一引用**：输入 `@` 或点击 **@ Cite**，即可检索并插入 7 类领域资源 URI，点击胶囊在右侧预览面板即时查阅详情。
- **图片粘贴与持久化**：支持直接粘贴或拖入截图，图片以产物形式落盘并写入账本，刷新、分叉（Fork）或回放（Replay）时视觉上下文完整保留。
- **视觉模型兼容提醒**：若附加图片时当前模型不支持视觉输入，输入框会自动提示并提供**一键切换视觉模型**。
- **单轮模型切换与 `/ Commands`**：随时覆盖当前轮次的模型，或输入 `/` 唤起内置命令与按角色分流的斜杠技能（详见 [斜杠命令与技能](./slash-commands.zh-CN.md)）。

## Rewind & Replay 旋钮调参工作台

CrewDesk 把对话记录升级为可交互的实验台，而不是只读历史：

- **回溯分叉实验（Rewind / Fork）**：从任意历史消息序号（`seq`）分叉实验分支，现场调整**模型**、**系统提示词覆盖**、**推理强度（reasoning effort）**或**工具覆盖（tool overrides）**并重跑，不影响主对话账本。
- **回放对比与演示播放（Replay）**：支持以流式渲染干净回放会话过程，直观对比不同参数组合的输出质量。
- **一键固化为 Eval 用例**：当某次 Rewind/Replay 成功复现线上问题或验证了更优参数，直接点击固化，将输入、断言与模拟回答沉淀进版本化的 `<dataDir>/evals/*.eval.json` 回归评测集（详见 [可观测性与回归评测](./observability.zh-CN.md)）。

## 一键评测反馈与右侧检查抽屉

- **消息级反馈驱动飞轮**：悬停任意已结算回复即可提交点赞/点踩、原因标签与备注，并一键将不满意的线上表现提升为回归评测用例。
- **轮次快捷操作**：支持 **Copy**（复制纯净 Markdown）、**Fork**（从指定 `seq` 分叉）、**Undo**（软删除 `undone: true`，从上下文移除但保留审计记录）、**Regenerate**（重生成），以及流式运行中直接 **Follow-up / Steer** 中途纠偏。
- **可拖拽右侧 Inspector 抽屉**：点击行内胶囊、**Expand** 或右上角上下文按钮打开抽屉（宽度支持 `360px` – `840px` 拖拽），不打断阅读位置即可审阅事项、引用资源与全屏产物。
- **右侧轮次刻度轨**：长对话中悬停右侧细线刻度，可快速定位并跳转到任意历史轮次。
