---
title: 安全模型、环境变量与排障
description: 单人自托管威胁模型、代码级运行时安全边界、核心环境变量参考与常见问题排查 FAQ。
---

# 安全模型、环境变量与排障

> **语言：** [English](./security-env.md) · **简体中文**

## 单人自托管威胁模型

CrewDesk 明确面向 **单人本机 / 自托管** 场景，Web 登录、BFF 与后端共享同一操作员身份，**不包含多租户隔离**。切勿直接暴露到公网作为多人共享服务使用。

完整规范见 [安全模型](../architecture/security-model.md)。

### 代码级强制的 7 条运行时安全边界

1. **默认仅监听本机**：backend（`:3000`）与 web（`:3001`）默认只绑定 `127.0.0.1`。
2. **Worker 仓库与分支隔离**：独立 Git 副本，`project_push` 仅放行 `agent/<runId>`，配合 `deny_write_paths` 与 `deny_commands`。
3. **沙箱脚本节点**：默认关闭（需 `WORKFLOW_SCRIPTS_ENABLED=1` 开启），跑在 `bubblewrap` / `sandbox-exec` 沙箱中，断网且禁读 `dataDir` 与 `.env`。
4. **Fail-Closed 人在环**：审批与问答持久化在 `pending_action`，超时默认拒绝。
5. **服务端密钥脱敏**：Provider Key 与 MCP 鉴权头只留后端，所有 HTTP 读取一律掩码。
6. **模型配置隔离**：子进程严格只读 `$OMA_HOME/models.yml`，防止被工作区劫持。
7. **HTML 产物沙箱**：HTML 预览运行在无 `allow-same-origin` 的 `<iframe sandbox="allow-scripts">` 中。

## 核心环境变量参考

| 环境变量 | 生效位置 | 说明 |
|---|---|---|
| `BACKEND_AUTH_TOKEN` | Backend + Web `.env` | Next.js BFF 与 Elysia 后端之间的共享鉴权令牌（由 `predev.sh` 或 `oma gateway` 自动生成）。 |
| `SESSION_SECRET` | Web `.env` | 签发 Web 会话 Cookie。 |
| `MOCK_PASSWORD` | Web `.env` | 源码首次启动的初始登录口令（文件权限 `0600`）。 |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `DEEPSEEK_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` | Backend | 各家模型 API Key（也可在 `/system/settings` 页面配置）。 |
| `WORKFLOW_SCRIPTS_ENABLED` | Backend | 设为 `1` 以显式启用沙箱 `script` 工作流节点（默认关闭）。 |
| `OMA_HOME` | Backend / CLI | 存放 `models.yml` 与 gateway 配置的目录（默认 `~/.oma`）。 |

## 常见问题排查（FAQ）

### 忘记 Web 登录口令

- **预编译 Gateway**：执行 `oma gateway status` 查看当前口令，或执行 `oma gateway passwd` 重置。
- **源码运行**：查看 `apps/web/.env` 中的 `MOCK_PASSWORD`，或运行 `bash scripts/reset-login-password.sh` 并重启后端。

### 后端健康检查

```bash
curl -s http://127.0.0.1:3000/health
# 正常返回：{"status":"ok"}
```

### 团队或模型选择器里某个引擎不可用

确认 `claude`、`pi` 或 `omp` 二进制已安装且位于后端运行用户的 `PATH` 中，并已配置对应 API Key。`oma` 随 CrewDesk 内置，无需单独安装。

### 拉取最新源码后本地开发库 Schema 报错

本地开发迁移面向首次启动路径。若旧开发库与新 Schema 冲突，停掉服务后删除 `apps/backend/.backend-data/`，重新执行 `bun run dev` 即可。
