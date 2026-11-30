---
title: MCP 服务集成
description: 理解按 Run 隔离注入的内置 Product MCP（product-tools / agent-config / workflow），以及在 /team/mcp 按成员挂载外部 MCP Server。
---

# MCP 服务集成

> **语言：** [English](./mcp.md) · **简体中文**

CrewDesk 在两层使用 Model Context Protocol（MCP）：**内置按次注入的 Product MCP**（Agent 操控 CrewDesk 产品自身）与 **外部 MCP Server**（连接你自己的内部工具与第三方服务）。

## 内置 Product MCP（按 Run 隔离签发）

无论成员运行在 `oma`、Claude Code、`pi` 还是 `omp`，后端在每次 Run 启动时按角色与权限边界动态注入最多三个内置 Product MCP：

| Product MCP 服务 | 职责 | 代表工具 |
|---|---|---|
| **`product-tools`** | 团队派单、事项、Wiki、产物、提醒与交付 | `dispatch`、`steer_worker`、`cancel_worker`、`ask_question`、`requirement_track`、`wiki_query`、`wiki_patch`、`artifact_upload`、`project_push`、`remind_me` |
| **`agent-config`** | 成员与项目配置提案（`提议 ≠ 保存`） | `team_list`、`agent_read`、`agent_write`、`agent_create`、`project_propose`、`project_attach` |
| **`workflow`** | 读取与起草经 Schema 校验的工作流 DAG | `workflow_read`、`workflow_write` |

**单次令牌安全**：每次 Run 分配独立临时 Bearer Token，绑定该次 Run 的冻结权限，**Run 结算瞬间即吊销**。

## 挂载外部 MCP Server（`/team/mcp`）

进入 **Capabilities → MCP**（`/team/mcp`）统一登记外部 MCP 服务（工单系统、内部 API、文档检索、只读数据库工具等）：

1. 添加 stdio 命令或 HTTP/SSE 类型的 MCP Server 配置及可选鉴权头；
2. 在 **Team & Projects → Members**（`/team/<agentId>/edit`）中为每个成员独立勾选需要启用的 MCP 服务；
3. **密钥脱敏**：所有 MCP 鉴权 Header 与 Token 仅留后端，浏览器侧读取一律掩码展示；
4. 外部 MCP 工具调用在 `ReasoningTrace` 中带服务名标签清晰展示，并完整受成员审批策略约束。
