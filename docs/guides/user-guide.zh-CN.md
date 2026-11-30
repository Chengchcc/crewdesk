---
title: 快速开始与功能导览
description: 两分钟本地安装 CrewDesk、配置模型厂商，并按功能模块深入掌握每个产品工作台的用法。
---

# 快速开始与功能导览

> **语言：** [English](./user-guide.md) · **简体中文**

**CrewDesk** 用单机 **Bun + SQLite** 技术栈，把分散在终端里的多个 Coding Agent（`oma`、Claude Code、`pi`、`omp`）组织成一支可协作、可审计、可自托管的 AI 工程团队——无需外部数据库与消息队列。

## 1. 安装与首次启动

### 方式一：预编译 CLI + Gateway（推荐）

一条命令安装 `oma` 与预编译的 backend + web 产物（系统需有 `tar` 与 `zstd`，缺 Bun 会自动安装）：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up        # 前台运行；加 -d 放后台，健康检查通过后返回
```

1. 打开 `http://127.0.0.1:3001/login`。
2. 使用终端打印的登录口令登录（口令以 `0600` 权限保存在 `~/.oma/gateway-secrets.json`）。
3. 随时执行 `oma gateway status` 查看运行状态或找回口令；执行 `oma update` 同步升级代码而不影响 `~/.oma/gateway-data/` 中的数据。

### 方式二：从源码运行

如需参与开发或本地定制，请阅读 [开发环境指南](./development.md)，或直接运行：

```bash
git clone https://github.com/Chengchcc/crewdesk.git
cd crewdesk
bun install
export ANTHROPIC_API_KEY=sk-ant-...
bun run dev
```

## 2. 配置第一个模型厂商

1. 进入 **System → Settings**（`/system/settings`），配置至少一家厂商的 API Key（支持 **Anthropic**、**OpenAI**、**DeepSeek**、**Groq**、**OpenRouter**）。所有密钥仅存在后端并在读取时脱敏。
2. 如需接入自建兼容网关或覆盖模型参数，编辑 `~/.oma/models.yml`。

## 3. 按功能模块深入阅读

以下是 CrewDesk 六大核心功能模块的完整使用手册：

| 功能手册 | 对应页面 | 核心内容 |
|---|---|---|
| **[对话控制台、人在环交互与产物预览](./chat-and-artifacts.zh-CN.md)** | `/today`、`/chat`、`/artifacts` | Today 收件箱、斜杠命令、按轮切换模型、持久化 Ask 问答卡片、Fail-Closed 审批、行内胶囊、HTML/SVG 内嵌实时预览与产物画廊。 |
| **[团队成员、项目仓库、技能与 Coding 终端](./team-and-coding.zh-CN.md)** | `/team`、`/team/projects`、`/team/skills`、`/team/mcp`、`/coding` | 四引擎混用（`oma` / Claude Code / `pi` / `omp`）、`SOUL.md` 人设、`提议 ≠ 保存`、`agent/<runId>` 隔离分支、浏览器 PTY 终端、`/agent_doctor` 与 `/agent_fanout`。 |
| **[事项追踪、二号成员交付门与 Git Wiki](./requirements-and-wiki.zh-CN.md)** | `/requirements`、`/wiki` | 跨会话目标与验收标准追踪、二号成员独立核验交付门如何防止自证、Git 驱动的来源引用共享 Wiki 与 CAS 更新。 |
| **[Agentic Workflow 编排与定时提醒](./workflows-and-reminders.zh-CN.md)** | `/workflows` | 可视化 DAG（`agent` / 沙箱 `script` / `human` 节点）、JSON-Logic 条件路由、cron 定时触发、`/workflow_design` 侧边对话起草与 `/reminder_manage`。 |
| **[飞书频道同步与 `oma` CLI / TUI](./channels-and-cli.zh-CN.md)** | `/channels` | Web ↔ 飞书/Lark 实时同步与 `open_id` 白名单、独立 `oma` TUI（含终端原生 Mermaid 渲染）与 `oma gateway` 完整运维命令。 |
| **[可观测性、评测套件、安全与排障](./observability-and-security.zh-CN.md)** | `/system`、`/system/evals`、`/system/authority`、`/system/settings` | Run 追踪树、Token 与缓存统计、评测回归套件、单人自托管安全边界与常见问题排查。 |

## 4. 推荐上手 10 分钟路径

1. **绑定一个 Git 仓库**：在 **Team & Projects → Projects** 中登记仓库（或直接对 PA 输入 `/project_manage`）并授权给开发 Worker。
2. **在 `/chat` 发一个真实目标**：例如让 PA 先只读调研某个模块并输出方案，再决定是否派发改代码。
3. **体验核心交互**：展开折叠的工具执行轨迹、点击正文里的事项与产物胶囊在右侧 Inspector 抽屉查看详情，再试试 `/help` 和左下角 **Model** 临时切换模型。
4. **了解底层架构**：想深入理解单一账本、ACP 执行轨与工程不变量，可继续阅读 [系统总览](../architecture/system-overview.zh-CN.md) 与 [设计哲学](../architecture/design-philosophy.zh-CN.md)。
