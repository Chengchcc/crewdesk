---
title: CrewDesk 使用指南
description: 从零安装、配置模型与团队、日常对话派单、审批核验到 Workflow 编排与 oma CLI 的完整使用手册。
---

# CrewDesk 使用指南

> **语言：** [English](./user-guide.md) · **简体中文**

本指南覆盖 CrewDesk 的完整日常用法：安装与首次登录、配置模型与飞书频道、通过超级助理（PA）推进日常研发、审批与交付核验、可视化 Workflow 编排、Git Wiki 知识沉淀以及独立 `oma` CLI/TUI 操作。

## 1. 安装与首次启动

### 方式一：预编译 CLI + Gateway（推荐）

一条命令安装 `oma` 及预编译的 backend + web 产物（系统需有 `tar` 与 `zstd`，缺 Bun 会自动安装）：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up        # 前台运行；加 -d 放后台，健康检查通过后返回
```

启动完成后：

1. 浏览器打开 `http://127.0.0.1:3001/login`。
2. 输入终端打印的登录口令（口令以 `0600` 权限保存在 `~/.oma/gateway-secrets.json`）。
3. 后续可用 `oma gateway status` 查看运行状态和口令；修改口令可在 Web **Settings → Login password** 操作，或执行 `oma gateway passwd`。

程序（`~/.oma/gateway/`）与数据（`~/.oma/gateway-data/`）分离落盘，执行 `oma update` 升级版本不会动到已有会话、产物与配置。

### 方式二：从源码运行

如需参与开发或本地定制，请参考 [开发环境指南](./development.md)，或直接执行：

```bash
git clone https://github.com/Chengchcc/crewdesk.git
cd crewdesk
bun install
export ANTHROPIC_API_KEY=sk-ant-...
bun run dev
```

## 2. 配置模型厂商与可选飞书频道

### 配置 LLM Provider

CrewDesk 内置支持 **Anthropic**、**OpenAI**、**DeepSeek**、**Groq**、**OpenRouter** 及兼容协议的自定义网关：

1. 进入 Web 控制台 **System → Settings**（`/system/settings`）配置各家 API Key 与默认模型（密钥仅存后端，所有 HTTP 读取接口默认掩码脱敏）。
2. 如需接入自建代理或自定义模型列表，编辑 `~/.oma/models.yml`。子进程严格只从 `$OMA_HOME/models.yml` 读取配置，与 Agent 可写工作区物理隔离。

### 可选：接入飞书 / Lark 机器人

想在手机或桌面飞书里随时找 PA，并与 Web 控制台实时同步：

1. 进入 **System → Channels**（`/channels`）按向导填入飞书应用凭据。
2. 在 `allowed_senders` 中填入你自己的 `open_id`——未授权发件人与机器人自身消息会被自动丢弃。

## 3. 核心概念与工作台地图

CrewDesk 在代码层划清了三层职责边界：

| 模块 / 角色 | 解决什么问题 |
|---|---|
| **Today 收件箱**（`/today`） | 你的注意力首页：待决人工审批与提问、进行中的事项、近期会话与团队实时状态。 |
| **超级助理 PA** | 守在 **Work sessions**（`/chat`）前台的总协调者。物理上无 `bash` 和代码仓读写权限——专职澄清需求、登记事项、选人派单与维护 Wiki。 |
| **专职 Worker** | 在独立子会话与隔离 Git 副本里干活的执行成员（开发、评审、调研等），按成员混用 **`oma`**、**Claude Code**、**`pi`**、**`omp`**。 |
| **事项 Requirements**（`/requirements`） | 跨会话持久追踪的真实目标、约束条件、验收标准，以及关联的 Run、工作区与产物。 |
| **产物 Artifacts**（`/artifacts`） | 以 `artifacts://<folder>/<filename>` 寻址的带类型交付物，带 SHA-256 校验与内嵌预览（Markdown、沙箱 HTML、SVG、图片、JSON、PDF）。 |
| **共享 Git Wiki**（`/wiki`） | 落在 Git 仓库里的团队长期知识库，带原始来源引用与 CAS 版本防冲突更新。 |

![Today 收件箱](../screenshots/today.png)

## 4. 在对话控制台推进日常研发

打开 **Work sessions**（`/chat`）即可与你的超级助理（PA）对话。

![对话控制台](../screenshots/chat.png)

### 向 PA 下达目标

直接描述你想要的结果和验收标准，而不必逐条指挥命令，例如：

> 「给 `/webhooks/stripe` 补原子幂等校验和回归测试，完成后让评审成员独立核验 diff 再汇报给我。」

PA 会按完整闭环推进：

1. 将真实目标沉淀为 **事项（Requirement）**（目标、约束、验收标准）。
2. 向 **开发 Worker** 派发独立子会话与隔离 Git 副本。
3. Worker 遇到信息缺口时先向 PA 提问；需要你拍板时弹出持久化的 **Ask 问答卡片**，刷新页面后问答记录依然完整保留在前后文之间。
4. 涉及高风险命令或写路径时停在 **fail-closed 审批卡**上（超时默认拒绝）。
5. 开发成员只推 `agent/<runId>` 分支；未经第二位独立成员（如评审 Worker）核验前，后端自动在交付中标注 **「未经核验」**。

### 斜杠命令与临时切换模型

在对话输入框中：

- 输入 `/` 或点击 **/ Commands** 呼出内置命令与角色技能：
  - `/clear` — 清空 Agent 会话记忆（保留聊天记录）
  - `/compact` — 压缩历史上下文释放窗口
  - `/stop` — 中止当前运行中的 Agent
  - `/title <标题>` — 修改当前会话标题
  - `/export` — 导出当前对话为 Markdown
  - `/help` — 查看全部可用命令
- 点击输入框左下角的 **Model** 选择器，可随时为下一轮对话临时切换引擎或模型，不影响成员已保存的默认配置。

### 行内胶囊、内嵌预览与右侧 Inspector

- 正文里的事项链接和 `artifacts://` 地址会自动渲染为可点击的行内胶囊，点击即可在可拖拽宽度的右侧 **Inspector** 抽屉中查看详情。
- 本轮产出的可视化交付物（**HTML**、**SVG**、**PNG/JPG/WebP**）直接在对话流中限高实时预览：HTML 运行在 `sandbox="allow-scripts"` 沙箱 iframe 中，支持 **Preview / Source** 切换与一键 **Expand** 展开。

## 5. 用对话操控整个控制台（Skills + 提议 ≠ 保存）

成员、项目、工作流编辑页都自带侧边 PA 对话面板，输入 `/` 即可用自然语言操作控制台：

| 斜杠技能 | 适用角色 | 能直接完成什么 |
|---|---|---|
| `/member_manage` | PA | 查看团队花名册，提议新增成员或修改引擎、模型、角色与写路径权限。 |
| `/project_manage` | PA | 注册或编辑 Git 项目，经人工批准给 Worker 绑定或解绑仓库。 |
| `/requirement_memory` | PA | 跨会话登记、更新和召回事项（Requirement）。 |
| `/team_dispatch` | PA | 拆解任务、派发与中途纠偏/中止运行中的 Worker，查看交付产物。 |
| `/wiki_manage` | PA | 检索、按来源引用沉淀、安全更新并定期巡检共享 Git Wiki。 |
| `/reminder_manage` | PA | 在当前会话中创建、查看或取消一次性提醒与 UTC cron 周期巡检。 |
| `/workflow_design` | PA / Worker | 生成并经 Schema 校验的 `*.workflow.json` DAG，直接送入可视化编辑器。 |
| `/worker_delivery` | Worker | 推送 `agent/<runId>` 分支、上传带类型产物并汇报核验状态。 |
| `/agent_doctor` | Worker | 对照账本事实诊断队友记忆漂移，给出定向修复建议。 |
| `/agent_fanout` | Worker | 发起并行子 Agent 扇出（单批最多 64 项 / 8 并发）或沙箱编排脚本。 |

**核心安全契约 —— 提议 ≠ 保存**：控制面技能绝不会静默覆盖配置。所有改动都以逐字段对比的 **Proposal 卡片**呈现，点击「填入表单」→ 人工审阅 diff → 显式点击「保存」才真正生效。

## 6. 团队成员、代码仓与浏览器终端

### 团队与四引擎混用（`/team`）

进入 **Team & Projects → Members** 管理你的 AI 团队：

- 为每个成员独立指派引擎：**`oma`**、**Claude Code**、**`pi`** 或 **`omp`**。
- 单独配置人设（`SOUL.md`）、技能包（`/team/skills`）、外部 MCP Server（`/team/mcp`）以及工具权限策略（`ask` / `auto` / `deny`、`deny_write_paths`、`deny_commands`）。

![多引擎团队](../screenshots/team.png)

### 项目绑定与 Coding 终端（`/team/projects`、`/coding`）

1. 在 **Projects** 中登记本地或远端 Git 仓库并授权给指定 Worker。
2. Worker 全程在独立 Git 副本中开发，`project_push` 仅允许推回 `agent/<runId>` 分支（禁止直推 `main` / `master`）。
3. 随时进入 **Coding**（`/coding`）在浏览器中直接打开对应工作区的交互式 PTY 终端接管调试。

## 7. Agentic Workflow 与定时巡检

进入 **Workflows**（`/workflows`）编排可重复执行的多节点自动化流程：

![Workflow DAG](../screenshots/workflow-execution.png)

- **节点类型**：
  - `start` / `end` — 起点与终态节点
  - `agent` — 派发一次 Agent Run，支持用 `outputSchema` 约束结构化输出
  - `script` — 运行在 `bubblewrap` / `sandbox-exec` 进程沙箱中（需显式开启 `WORKFLOW_SCRIPTS_ENABLED=1`，断网且不可读取 `dataDir` 和 `.env`）
  - `human` — 暂停流程并弹出 Web 表单等待人工确认或填表
- **条件路由与触发**：用 JSON-Logic 编写条件边（节点完成时冻结进 `CompletionRecord.routedTo`），可挂载 UTC cron 定时触发器。
- 在编辑器右侧边栏输入 `/workflow_design`，直接让 PA 帮你生成并校验 DAG 草案。

## 8. Git 驱动的共享 Wiki

进入 **Capabilities → Wiki**（`/wiki`）浏览沉淀下来的架构说明、排障手册与项目经验。

![Git Wiki](../screenshots/wiki.png)

- 完成重要调研或故障排查后，让 PA 执行 `/wiki_manage`，即可把结论连同原始来源引用提交到 Git Wiki，后续派单给新 Worker 时自动复用。

## 9. 独立使用 `oma` CLI 与 TUI

`oma` 既是 CrewDesk 内置的 ACP 引擎，也可以独立作为终端 Agent 使用：

```bash
oma                                               # 在当前目录启动交互式 TUI
oma -p "用三句话总结 docs/architecture/README.md"   # 执行一次非交互式命令行问答
oma gateway up -d                                 # 后台启动 backend + web
oma gateway status                                # 查看版本、健康状态与登录口令
oma gateway down                                  # 停止后台 gateway
oma update --check                                # 检查 CLI 与 gateway 新版本
```

![Oma TUI](../screenshots/oma-tui-mermaid.png)

## 10. 安全边界与日常排障

- **威胁模型**：CrewDesk 面向**单人本机 / 自托管**场景（默认仅监听 `127.0.0.1`），切勿作为多租户服务直接暴露公网。完整说明见 [安全模型](../architecture/security-model.md)。
- **观测与追踪**（`/system`）：查看每次 Run 的步骤耗时、Token 用量、评测套件与失败堆栈。
- **重置登录口令**：预编译版执行 `oma gateway passwd`，源码运行版执行 `bash scripts/reset-login-password.sh` 并重启后端。
- **深入内部原理**：继续阅读 [系统总览](../architecture/system-overview.zh-CN.md) 或 [设计哲学](../architecture/design-philosophy.zh-CN.md)。
