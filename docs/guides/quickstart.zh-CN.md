---
title: 快速安装与启动
description: 通过预编译 CLI + Gateway 或源码两分钟本地启动 CrewDesk，完成首次登录与模型配置。
---

# 快速安装与启动

> **语言：** [English](./quickstart.md) · **简体中文**

CrewDesk 基于单机 **Bun + SQLite** 运行，无需 Docker Compose、Postgres 或 Redis。

## 方式一：预编译 CLI + Gateway（推荐，最快跑通）

一条命令安装 `oma` 及预编译的 backend + web 产物（系统需有 `tar` 与 `zstd`，缺 Bun 会自动安装）：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up        # 前台运行；加 -d 放后台，健康检查通过后返回
```

> 当前带 `oma gateway` 的版本发布在 npm `rc` 通道，需传 `OMA_VERSION=rc`。安装脚本只落盘到 `~/.oma/gateway/`，不会擅自拉起后台服务。

也可以手动通过 Bun 安装：

```bash
bun add -g @chengchenccc/oh-my-agent@rc
oma gateway fetch     # Bun 默认跳过 postinstall，因此需手动拉取 gateway 产物
oma gateway up -d
```

### 首次登录

1. 浏览器打开 `http://127.0.0.1:3001/login`。
2. 输入 `oma gateway up` 打印的口令（以 `0600` 权限存在 `~/.oma/gateway-secrets.json`）。
3. 随时可在 Web **Settings → Login password** 或执行 `oma gateway passwd` 修改口令。

程序目录（`~/.oma/gateway/`）与数据目录（`~/.oma/gateway-data/`）完全分离，执行 `oma update` 升级不会动到已有 SQLite 数据、产物和工作区。

## 方式二：从源码运行

**前置依赖**：Bun `>= 1.3.14`（CI 使用 `1.4.4`）、`ripgrep`、`bubblewrap`、`openssl`。

```bash
git clone https://github.com/Chengchcc/crewdesk.git
cd crewdesk
bun install
export ANTHROPIC_API_KEY=sk-ant-...   # 其他厂商可分别启动 dev:backend 与 dev:web
bun run dev
```

`bun run dev` 会自动执行 `scripts/predev.sh`（生成含随机 `BACKEND_AUTH_TOKEN`、`SESSION_SECRET`、`MOCK_PASSWORD` 的 `.env`、运行迁移、准备 Monaco 静态资源）并同时启动 backend（`:3000`）与 web（`:3001`）。

健康检查：

```bash
curl -s http://127.0.0.1:3000/health
# {"status":"ok"}
```

## 配置第一个模型厂商并发出首条任务

1. 打开 **System → Settings**（`/system/settings`）填入至少一家 API Key（**Anthropic**、**OpenAI**、**DeepSeek**、**Groq**、**OpenRouter**），或在 `~/.oma/models.yml` 配置自定义网关（详见 [模型厂商与 `models.yml`](./providers.zh-CN.md)）。
2. 在 **Team & Projects → Projects**（`/team/projects`）或对话中调用 `/project_manage` 绑定一个本地 Git 仓库给开发 Worker。
3. 打开 **Work sessions**（`/chat`）对超级助理发出第一条目标：
   > 「梳理这个仓库的目录结构，用 5 条要点总结核心入口，并上传一份概览产物。」

下一步：阅读 [Today 与对话控制台](./chat.zh-CN.md) 或 [PA + Worker 协作模型](./team-model.zh-CN.md)。
