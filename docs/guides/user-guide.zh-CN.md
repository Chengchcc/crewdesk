---
title: 文档总览
description: CrewDesk 完整使用文档——两分钟启动、核心能力详解、四引擎与模型配置、技能与 MCP 定制、多端同步以及安全参考。
---

# CrewDesk 使用文档

> **语言：** [English](./user-guide.md) · **简体中文**

**CrewDesk** 是基于单机 **Bun + SQLite** 的自托管 AI 工程团队工作台：一位**超级助理（PA）**守在前台管理你的注意力，多位专职 **Worker** 在隔离 Git 副本中跨**四个 Coding 引擎**（`oma`、Claude Code、`pi`、`omp`）协作执行，Web、飞书与 `oma` TUI 实时同步同一份账本。

> **初次使用？** 直接进入 [快速安装与启动](./quickstart.zh-CN.md)，两分钟跑通本地工作台。

## 快速开始

- **[快速安装与启动](./quickstart.zh-CN.md)** — 一条命令安装预编译 `oma` CLI + Gateway 产物或从源码启动，首次登录并配置模型厂商。
- **[Today 与对话控制台](./chat.zh-CN.md)** — `/today` 与 `/chat` 日常工作流：折叠执行轨迹、派单树、右侧 Inspector、分叉、撤销与重新生成。
- **[斜杠命令与技能速查](./slash-commands.zh-CN.md)** — 全部内置会话命令（`/clear`、`/compact`、`/stop`、`/title`、`/export`、`/help`）与 10 个按角色分流的斜杠技能。

## 核心能力

- **[PA + Worker 协作模型](./team-model.zh-CN.md)** — 代码级强制的前台/车间硬隔离、`提议 ≠ 保存`、`/agent_doctor` 与 `/agent_fanout`。
- **[事项追踪与二号成员交付门](./requirements.zh-CN.md)** — 跨会话追踪目标与验收标准，通过独立评审员解除「未经核验」交付门。
- **[产物与实时预览](./artifacts.zh-CN.md)** — 行内 `artifacts://` 胶囊、对话内沙箱 HTML/SVG/图片实时预览与 `/artifacts` 产物画廊。
- **[Git 共享 Wiki](./wiki.zh-CN.md)** — 带 `raw/` 来源引用、CAS 并发安全更新与自动巡检的 Git 知识库。
- **[项目绑定与 Coding 终端](./coding.zh-CN.md)** — 登记 Git 仓库、强制 `agent/<runId>` 推送隔离与浏览器内 PTY worktree 终端。

## 引擎与模型

- **[四引擎接入（ACP）](./harnesses.zh-CN.md)** — 同一支团队混用 `oma`、Claude Code、`pi`、`omp`，统一走 ACP 子进程边界。
- **[模型厂商与 `models.yml`](./providers.zh-CN.md)** — 内置厂商配置、自建代理网关配置及对话内按轮临时切换模型。

## 定制与扩展

- **[技能包与 `SOUL.md`](./skills.zh-CN.md)** — 工作区纯文件配置、两段式渐进技能加载、角色权限分流与 Git/ZIP 自定义技能包。
- **[MCP 服务集成](./mcp.zh-CN.md)** — 按次注入的 Product MCP（`product-tools` / `agent-config` / `workflow`）与外部 MCP Server 挂载。
- **[Workflow 编排与定时提醒](./workflows.zh-CN.md)** — 可视化 DAG（`agent` / 沙箱 `script` / `human` 节点）、JSON-Logic 路由、cron 定时与 `/reminder_manage`。

## 多端与命令行

- **[飞书 / Lark 机器人](./lark.zh-CN.md)** — Web ↔ 飞书实时账本同步、接入向导与 `open_id` 白名单防护。
- **[`oma` CLI、TUI 与 Gateway](./cli.zh-CN.md)** — 独立终端 Agent（含原生 Mermaid 渲染）与 `oma gateway` 完整生命周期命令。

## 参考与安全

- **[审批、Ask 问答与权限围栏](./approvals.zh-CN.md)** — 持久化 Ask 问答卡片、Fail-Closed 审批、路径围栏与命令黑名单。
- **[可观测性与评测套件](./observability.zh-CN.md)** — Run 追踪树、Token/缓存统计、回归评测套件（`/system/evals`）与权限审计。
- **[安全模型、环境变量与排障](./security-env.zh-CN.md)** — 单人自托管威胁模型、常用环境变量、口令重置与 FAQ。
- **[开发环境指南](./development.md)** · **[设计哲学](../architecture/design-philosophy.zh-CN.md)** — 本地贡献者流程与八条架构原则。
