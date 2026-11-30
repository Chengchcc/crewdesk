---
title: 文档总览
description: CrewDesk 完整使用文档——围绕「注意力管理 × AI-Native 工程闭环」构建的单机 Bun + SQLite 多 Agent 团队控制台。
---

# CrewDesk 使用文档

> **语言：** [English](./user-guide.md) · **简体中文**

**CrewDesk** 是面向个人与研发团队的自托管 **AI-Native 工程团队控制台**，在单机 **Bun + SQLite** 栈上围绕 **人类注意力管理** 与 **AI-Native 自进化闭环** 设计。

当研发从单个 Coding Agent 扩展成多引擎团队，最先到达瓶颈的不是 Token 额度，而是人的注意力。CrewDesk 的产品模型由两条核心支柱构成：

| 支柱 | 解决的核心问题 | 关键能力 |
|---|---|---|
| **注意力管理** | 把多终端噪音、Worker 内部来回与原始日志挡在视野之外，让你只把精力花在不可替代的决策上。 | [PA 前台与 `/today` 待决收件箱](./chat.zh-CN.md)、持久化 [Ask 问答卡与 Fail-Closed 审批](./approvals.zh-CN.md)、[二号成员交付门](./requirements.zh-CN.md)、`提议 ≠ 保存`、零日志 [AI 健康摘要](./observability.zh-CN.md)。 |
| **AI-Native 工程闭环** | 让每一次对话、回放、故障与交付都可寻址、可调参复现、可沉淀为回归用例并持续自进化。 | [四引擎统一 ACP 接入](./harnesses.zh-CN.md)、7 类 `@ Cite` [统一资源协议与实时 HTML 预览](./artifacts.zh-CN.md)、[Rewind / Replay 调参工作台](./chat.zh-CN.md)、[回归评测与 Auto-Tune 回归门](./observability.zh-CN.md)、[Git Wiki 知识飞轮](./wiki.zh-CN.md)。 |

> **第一次上手？** 直接进入 [快速安装与启动](./quickstart.zh-CN.md)，两分钟即可在本地跑通整套控制台。

## 快速开始

- **[快速安装与启动](./quickstart.zh-CN.md)** — 使用预编译 `oma` CLI + Gateway 一键安装或从源码启动，完成登录与首个模型厂商配置。
- **[Today 与对话控制台](./chat.zh-CN.md)** — 注意力优先的 `/today` 收件箱，以及 `/chat` 中的折叠推理轨迹、`@ Cite` 统一资源选择器、图片粘贴、**Rewind / Replay 旋钮调参**与一键评测反馈。
- **[斜杠命令与技能](./slash-commands.zh-CN.md)** — 内置会话命令（`/clear`、`/compact`、`/stop`、`/title`、`/export`、`/help`）与全部 11 个按角色分流的 Product MCP 斜杠技能。

## 核心能力

- **[PA + Worker 协作模型](./team-model.zh-CN.md)** — 代码级强制的注意力防火墙、逐级升级机制、`提议 ≠ 保存` + 提案评测回归门，以及 `/agent_doctor` 与 `/agent_fanout`。
- **[事项追踪与交付门](./requirements.zh-CN.md)** — 跨会话沉淀真实目标与验收标准，并以「二号成员交付门」强制独立核验后才放行。
- **[产物系统与实时预览](./artifacts.zh-CN.md)** — 7 类统一领域资源 URI（`artifacts://`、`requirements://`、`wiki://`、`workflows://`、`projects://`、`chats://`、`agents://`）、正文紧凑胶囊 Chip、对话内嵌沙箱 HTML/SVG 实时预览与 `/artifacts` 证据库。
- **[Git 共享 Wiki](./wiki.zh-CN.md)** — 带来源引用的纯 Markdown 知识库、CAS 并发安全更新、`/wiki_lint` 巡检，以及让 PA 替你直接答复 Worker 阻塞的知识飞轮。
- **[项目与 Coding 终端](./coding.zh-CN.md)** — 注册 Git 仓库、强制只推 `agent/<runId>` 分支，以及在浏览器中直连工作区 PTY 终端。

## 引擎与模型

- **[四引擎接入（ACP）](./harnesses.zh-CN.md)** — 在同一条 Agent Client Protocol 子进程边界下混用 `oma`、Claude Code、`pi` 与 `omp`。
- **[厂商与 `models.yml`](./providers.zh-CN.md)** — 配置内置厂商、自定义 OpenAI/Anthropic 兼容网关、视觉模型缺失一键切换提示以及单轮模型覆盖。

## 定制与扩展

- **[技能包与 `SOUL.md`](./skills.zh-CN.md)** — 工作区即配置、两阶段渐进式技能加载、角色隔离（`front` / `worker`）与自定义 Git/ZIP 技能包。
- **[MCP 服务集成](./mcp.zh-CN.md)** — 按 Run 隔离的内置 Product MCP（`product-tools`、`agent-config`、`workflow`）以及按成员挂载外部 MCP 服务。
- **[Workflow 编排与定时提醒](./workflows.zh-CN.md)** — 可视化 DAG 编排器（`agent`、bubblewrap 沙箱 `script`、`human` 人工门禁）、JSON-Logic 路由、Cron 触发器与会话内 `/reminder_manage`。

## 多端与命令行

- **[飞书 / Lark 机器人](./lark.zh-CN.md)** — Web 与飞书双向实时同步、配置向导、斜杠命令与 `open_id` 发件人白名单。
- **[`oma` CLI、TUI 与 Gateway](./cli.zh-CN.md)** — 原生渲染 Mermaid 与工具卡片的独立终端运行时，以及 `oma gateway` 全生命周期运维命令。

## 参考与安全

- **[审批门禁与 Ask 问答](./approvals.zh-CN.md)** — 持久化 Ask 问答卡、Fail-Closed 工具审批、路径围栏（`deny_write_paths`）与命令围栏（`deny_commands`）。
- **[可观测性与回归评测](./observability.zh-CN.md)** — 零日志 **AI 健康摘要**、一键根因诊断 `run_diagnose`、带工具沙箱与 `mockAnswers` 的 **Functional Evals**、实验通过率趋势图、**Auto-Tune 调优提案**与提案回归门禁。
- **[安全模型、环境变量与排障](./security-env.zh-CN.md)** — 单人自托管威胁模型、核心环境变量、口令重置与常见问题排查。
- **[本地开发指南](./development.md)** 与 **[设计哲学](../architecture/design-philosophy.zh-CN.md)** — 贡献者开发流与 8 条核心架构原则。
