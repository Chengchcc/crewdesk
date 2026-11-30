---
title: 对话控制台、人在环交互与产物预览
description: 详解 Today 收件箱、对话工作台、斜杠命令、临时切换模型、Ask 问答卡片、Fail-Closed 审批以及 HTML/SVG/JSON 产物预览。
---

# 对话控制台、人在环交互与产物预览

> **语言：** [English](./chat-and-artifacts.md) · **简体中文**

**Today 收件箱**（`/today`）与 **Work sessions**（`/chat`）是日常与超级助理（PA）协作的主战场：在这里下达目标、拍板决策、审阅审批并直接预览交付物，不再被满屏终端日志淹没。

## Today 收件箱（`/today`）

把 `/today` 作为每天的入口总览，只展示真正需要人介入的事实：

- **待决决策**：跨所有会话汇总的待审批动作与 Worker 升级提问。
- **进行中事项**：当前活跃的 Requirements 及其进度。
- **近期工作会话**：带运行态指示灯的对话列表。
- **团队花名册**：PA 与各专职 Worker 的实时在线与负载状态。

![Today 收件箱](../screenshots/today.png)

## 对话工作台（`/chat`）

主会话始终由前台的 **超级助理（PA）** 承接。因为 PA 物理上没有 `bash` 和写代码工具，主对话只呈现清晰计划、关键决策与最终结论，具体代码读写都在隔离的 Worker 子会话里完成。

![对话控制台](../screenshots/chat.png)

### 一轮对话的结构

1. **可折叠执行轨迹（ReasoningTrace）**：运行中实时流式显示思考与工具步骤；落定后自动折叠为语义摘要（如 `Explored 3 items · 3 steps`），随时点击展开查看每个工具的原始 `INPUT` 与 `OUTPUT`。
2. **派单树（Dispatch Tree）**：PA 派发 Coder / Reviewer / Researcher 后，正文下方会挂出子任务摘要，一键跳进对应 Worker 的子会话或 Run 追踪页。
3. **行内实体胶囊**：正文中出现的事项链接（`/requirements/<id>`）和产物地址（`artifacts://<folder>/<filename>`）自动渲染为可点击的行内胶囊，不再裸露原始协议文本；点击立即在可拖拽宽度的右侧 **Inspector** 抽屉中打开详情。
4. **消息操作**：悬停任意已落定轮次可 **复制**、从该节点 **Fork** 分叉出新会话、**Undo**（软撤销出上下文）或 **重新生成** 最新回复。

## 斜杠命令与角色技能

在输入框中输入 `/` 或点击 **/ Commands** 呼出内置命令与 PA 技能：

| 命令 | 作用范围 | 行为说明 |
|---|---|---|
| `/clear` | 当前会话记忆 | 清空 Agent 工作记忆，但保留界面上可见的聊天历史。 |
| `/compact` | 上下文窗口 | 对早期对话做摘要压缩，释放长会话的上下文空间。 |
| `/stop` | 运行中任务 | 中止当前正在执行的 Agent 轮次。 |
| `/title <新标题>` | 会话标题 | 立即修改顶栏与左侧列表中的会话标题。 |
| `/export` | 本地导出 | 将当前会话完整导出为 Markdown 文件下载。 |
| `/help` | 本地提示 | 弹出全部内置命令说明。 |
| `/member_manage`、`/project_manage`、`/requirement_memory`、`/team_dispatch`、`/wiki_manage`、`/reminder_manage`、`/workflow_design` | PA 控制面技能 | 点名加载对应渐进式 Skill 与 Product MCP 工具。 |

## 按轮临时切换模型

点击输入框左下角的 **Model** 按钮，即可在不修改成员保存配置的前提下临时切换本轮引擎与模型：

- 选择 **Agent default** 恢复使用成员默认配置。
- 可直接切换任意已启用的引擎（`oma`、Claude Code、`pi`、`omp`）与模型（如 `anthropic/claude-opus-4-8`、`deepseek/deepseek-v4-pro`），适合对单个复杂问题临时切强模型。
- 每次 Run 实际使用的引擎、模型与 Token 消耗都会如实记入 `/system` 观测面板。

## 人在环交互（HITL）：问答与审批

CrewDesk 先将所有人类决策持久化进 SQLite（`pending_action`）再推送到前端——刷新页面或重启后端都不会丢状态。

### Ask 问答卡片（`ask_question`）

当 PA 或 Worker 需要你做产品/方案拍板（例如定时频率、保留天数、实现路径）时，会暂停并弹出 **AskQuestionCard**，支持单选、多选与自由补充输入：

- 输入中的草稿自动保存，防止误关页面丢失。
- 提交后卡片转为持久化的 **Answered 问答记录卡片**，完整保留原问题与你所选选项的可读文案，夹在提问前后的回复之间——刷新页面后依然清晰衔接，不会出现“Agent 自言自语”的断裂感。

### Fail-Closed 审批卡片

触发审批的工具调用（由成员 `permissionMode = "ask"`、声明为不可逆风险或越出冻结策略触发）会停在 **Approval Card** 上，展示工具名、参数与拦截理由：

- **允许（Approve）**：立即放行并恢复暂停中的 Run。
- **拒绝（Deny）**：拒绝该调用并把拒绝结果交回给模型。
- **超时默认拒绝（Fail-Closed）**：若长时间无人处理，超时自动按拒绝结算。

## 产物与实时预览（`/artifacts`）

Worker 与 Workflow 通过 `artifact_upload` 发布 `artifacts://<folder>/<filename>` 产物，并自动计算与校验 SHA-256 哈希账本。

### 对话内直接预览可视化产物

本轮产出的交付物直接展示在回复下方：

- **HTML（`.html` / `.htm`）**：直接内嵌在限高 `280px` 的沙箱 `<iframe sandbox="allow-scripts">` 中实时渲染（不带 `allow-same-origin`，隔绝同源 Cookie/DOM 访问），顶栏支持 **Preview / Source** 切换、**Expand** 展开到右侧全高抽屉与下载。
- **SVG 与图片（`.svg` / `.png` / `.jpg` / `.gif` / `.webp`）**：按自然比例居中内嵌展示，支持一键 **Expand** 放大。
- **Markdown / JSON / PDF / 纯文本**：以紧凑卡片呈现，点击 **Preview** 在右侧抽屉查看渲染后的 Markdown、2 空格格式化 JSON 或内嵌 PDF。

### 产物画廊（`/artifacts`）

进入 **Work → Artifacts** 集中管理全工作区交付物：

- 按类型（**All** / **Documents** / **Changes** / **Visual** / **Other**）、目录或关键字检索。
- 点击右上角 **Upload** 手动上传本地文件，供对话或 Workflow 引用。
- 每份产物都保留完整溯源（产出成员、Run、会话、事项）及 SHA-256 校验状态。
