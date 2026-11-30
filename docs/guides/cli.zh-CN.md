---
title: oma CLI、TUI 与 Gateway
description: 独立使用 oma 终端 Agent（原生支持 Mermaid 图表与工具卡片），并掌握 oma gateway 的启停、口令与升级命令。
---

# `oma` CLI、TUI 与 Gateway

> **语言：** [English](./cli.md) · **简体中文**

`oma`（`@chengchenccc/oh-my-agent`）兼具两种用法：既是 CrewDesk 内置的 ACP Coding 引擎，也可完全脱离后端独立运行，直连 LLM API 操作本地代码仓。

![Oma TUI](../screenshots/oma-tui-mermaid.png)

## 独立 CLI 与交互式 TUI

```bash
# 在当前目录启动交互式 TUI
oma

# 执行一次非交互式命令行问答
oma -p "用三句话总结 docs/architecture/README.md"
```

交互式 TUI（`packages/tui`）内置多行编辑器、可折叠工具调用卡片、流式 Markdown 与 **终端原生 Mermaid 图表渲染**。

## `oma gateway` 运维命令参考

通过预编译安装包（`install.sh` 或 `bun add -g @chengchenccc/oh-my-agent@rc`）安装后，用 `oma gateway` 统一管理 backend（`:3000`）与 web（`:3001`）：

| 命令 | 作用 |
|---|---|
| `oma gateway up` | 前台启动 backend + web，并打印登录地址与口令。 |
| `oma gateway up -d` | 后台启动 backend + web，待健康检查通过后返回。 |
| `oma gateway status` | 查看已安装版本、前后端进程健康状态与当前登录口令。 |
| `oma gateway down` | 停止后台运行的 gateway 进程。 |
| `oma gateway passwd` | 重置 Web 登录口令（`0600` 权限存在 `~/.oma/gateway-secrets.json`）。 |
| `oma gateway fetch` | 手动拉取与当前 CLI 版本匹配的预编译 gateway 产物（通过 `bun add -g` 安装时因 Bun 默认跳过 postinstall，需补跑此命令）。 |
| `oma update` | 同步升级 `oma` CLI 与 gateway 产物（加 `--check` 仅检查不落盘）。 |

## 目录分布（代码与数据隔离）

| 路径 | 内容 | `oma update` 是否覆盖 |
|---|---|---|
| `~/.oma/gateway/` | 预编译 backend + web 程序包 | 是（原子替换） |
| `~/.oma/gateway-data/` | SQLite 数据库、产物文件与成员工作区 | **否**（升级完整保留） |
| `~/.oma/models.yml` | 自定义模型厂商与代理配置 | **否** |
| `~/.oma/gateway-secrets.json` | Web 登录口令与内部密钥（权限 `0600`） | **否** |
