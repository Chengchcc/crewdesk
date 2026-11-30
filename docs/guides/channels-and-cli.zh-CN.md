---
title: 飞书频道同步与 oma CLI / TUI
description: 在 Web 控制台、飞书 / Lark 机器人与独立 oma CLI/TUI 之间实时同步同一份对话账本，并掌握 oma gateway 全部运维指令。
---

# 飞书频道同步与 `oma` CLI / TUI

> **语言：** [English](./channels-and-cli.md) · **简体中文**

CrewDesk 的多端原则是 **一份 SQLite 对话账本，多端实时投影**：手机上在飞书里给 PA 发目标，回到电脑打开 Web 控制台点审批、看 HTML 产物、进 Coding 终端，全程无缝接力。

## 飞书 / Lark 机器人接入（`/channels`）

进入 **System → Channels** 将飞书或 Lark 自建应用绑定到你的超级助理（PA）。

### 接入步骤

1. 在飞书开放平台 / Lark Open Platform 创建企业自建应用，开启机器人能力、长连接事件订阅及收发消息权限。
2. 在 **System → Channels** 选择品牌（**飞书 Feishu** 或 **Lark**），填入 `App ID` 与 `App Secret` 并启用开关。
3. **配置 `allowed_senders` 白名单（强烈建议）**：
   - 填入允许和 PA 对话的 `open_id` 列表。
   - 不在白名单内的入站消息与机器人自身发出的消息都会被自动丢弃，防止越权操作或消息回环。
4. 连接成功后，飞书里的对话会实时写入同一份后端账本——复杂产物预览、多选项 Ask 卡片与 Coding 终端均可随时切到 Web 端继续。

## 独立 `oma` CLI 与 TUI

`oma` 既是 CrewDesk 内置的 ACP Coding 引擎，也可以脱离后端独立运行，直连 LLM API 操作本地代码仓。

![Oma TUI](../screenshots/oma-tui-mermaid.png)

### 交互式 TUI 与命令行单次问答

```bash
# 在当前仓库启动交互式 TUI
oma

# 跑一次非交互式命令行问答
oma -p "用三句话总结 docs/architecture/README.md"
```

交互式 TUI 内置多行编辑器、可折叠工具调用卡片、流式 Markdown 以及 **终端原生 Mermaid 图表渲染**。

### `oma gateway` 常用运维命令

通过预编译安装包（`install.sh` 或 `@chengchenccc/oh-my-agent@rc`）安装后，用 `oma gateway` 统一管理 backend（`:3000`）与 web（`:3001`）：

| 命令 | 作用 |
|---|---|
| `oma gateway up` | 前台启动 backend + web，并打印登录地址与口令。 |
| `oma gateway up -d` | 后台启动 backend + web，待健康检查通过后返回。 |
| `oma gateway status` | 查看已安装版本、前后端健康状态与当前登录口令。 |
| `oma gateway down` | 停止后台运行的 gateway 进程。 |
| `oma gateway passwd` | 重置 Web 登录口令（`0600` 权限存于 `~/.oma/gateway-secrets.json`）。 |
| `oma update` | 同步升级 `oma` CLI 与预编译 gateway 产物（加 `--check` 仅检查更新）。 |
| `oma gateway fetch` | 手动拉取与当前 CLI 版本匹配的 gateway 产物（使用 `bun add -g` 手动安装时因 Bun 默认跳过 postinstall，需补跑此命令）。 |

### 目录结构（代码与数据分离）

- **程序目录**：`~/.oma/gateway/`（`oma update` 时整体替换）
- **数据目录**：`~/.oma/gateway-data/`（SQLite 数据库、产物、工作区——升级绝不覆盖）
- **模型配置**：`~/.oma/models.yml`（自定义模型厂商、代理地址与模型覆盖）
- **登录密钥**：`~/.oma/gateway-secrets.json`（权限 `0600`）
