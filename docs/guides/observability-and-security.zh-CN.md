---
title: 可观测性、评测套件、安全与排障
description: 在 /system 查看 Run 链路追踪、Token 消耗与评测套件，理解单人自托管安全边界并快速排查常见问题。
---

# 可观测性、评测套件、安全与排障

> **语言：** [English](./observability-and-security.md) · **简体中文**

CrewDesk 会把每一次 Agent Run 的执行细节沉淀为结构化可审计遥测，同时严格与聊天账本解耦，既不污染对话，又随时可追查根因。

## 运行观测（`/system`）

进入 **System → Observability** 掌握整个团队的执行状态与成本：

- **Run 追踪树（`/system/runs/<runId>`）**：查看父子派单树、每次 Run 实际使用的引擎与模型、逐步工具耗时、失败详情与交付核验结论（`pass` / `fail`）。
- **Token 与缓存统计**：按单次 Run 或时间窗口查看输入、输出、Cache Read / Cache Write 消耗；未配置单价的自定义模型以 `—` 展示，避免误导性的 `$0.0000`。
- **结果反馈**：对已落定的 Run 标记反馈，沉淀后续评测基线。

## 评测套件（`/system/evals`）

进入 **System → Evals** 在调整 Prompt、切换模型或升级引擎时做回归验证：

- 为指定 Agent 或 Workflow 创建可版本管理的评测套件。
- 一键运行评测并逐条对比通过率（例如用同一组基准任务对比 `oma` + DeepSeek 与 Claude Code 的表现）。

## 权限总览与系统设置（`/system/authority`、`/system/settings`）

- **Authority**（`/system/authority`）：集中审视团队成员权限边界、活跃护栏策略与升级记录。
- **Settings**（`/system/settings`）：管理各家 LLM Provider API Key、默认模型、修改登录口令与工作台偏好设置。

## 安全模型（单人自托管）

CrewDesk 明确面向 **单人本机 / 自托管** 威胁模型，**不包含多租户隔离**——切勿将其直接暴露到公网作为多人共享服务使用。完整说明见 [安全模型](../architecture/security-model.md)。

运行时强制执行的核心安全边界：

1. **默认仅监听本机**：后端（`:3000`）与 Web（`:3001`）默认仅绑定 `127.0.0.1`。
2. **Worker 仓库与路径隔离**：独立 Git 副本运行，`project_push` 仅允许推送 `agent/<runId>` 分支（禁止直推 `main`/`master`）；`deny_write_paths`、`allow_write_paths` 与 `deny_commands` 拦截越界写与高危命令。
3. **沙箱脚本节点**：默认关闭（需显式设置 `WORKFLOW_SCRIPTS_ENABLED=1`），启用后运行在 `bubblewrap` / `sandbox-exec` 沙箱中，断网、独立 PID 命名空间，无法读取 `dataDir` 与 `.env`。
4. **Fail-Closed 人在环审批**：审批与提问持久化在 `pending_action`，超时默认拒绝。
5. **服务端密钥脱敏**：Provider API Key 与 MCP 鉴权头只留后端，所有 HTTP 读取接口默认掩码返回。
6. **模型配置隔离**：子进程只从 `$OMA_HOME/models.yml` 读取模型与网关地址，防止 Agent 可写工作区篡改后续 Run 的 provider 指向。
7. **HTML 产物沙箱隔离**：对话与抽屉内的 HTML 预览运行在 `<iframe sandbox="allow-scripts">`（不含 `allow-same-origin`），隔绝不可信脚本访问控制台源与登录 Cookie。

## 常见问题排查（FAQ）

### 忘记 Web 登录口令

- **预编译 Gateway**：执行 `oma gateway status` 查看当前口令，或执行 `oma gateway passwd` 重置。
- **源码运行**：查看 `apps/web/.env` 中的 `MOCK_PASSWORD`，或运行 `bash scripts/reset-login-password.sh` 后重启后端。

### 检查后端健康状态

```bash
curl -s http://127.0.0.1:3000/health
# 正常返回：{"status":"ok"}
```

### 成员或模型选择器里某个引擎显示不可用

检查对应底层 CLI（`claude`、`pi`、`omp`）是否已安装并在后端进程的 `PATH` 中，同时确认 **Settings** 或 `~/.oma/models.yml` 已配置对应 API Key。`oma` 已随 CrewDesk 内置，无需额外安装。

### 拉取最新源码后本地开发库 Schema 报错

本地开发迁移面向首次启动路径。若源码开发期 Schema 变更导致旧开发库启动异常，停掉服务后删除 `apps/backend/.backend-data/`，再重新执行 `bun run dev` 即可重建。
