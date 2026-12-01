---
title: 飞书 / Lark 机器人
description: 在 /channels 接入飞书或 Lark 机器人，实现与 Web 控制台同一账本的实时同步，并用 open_id 白名单防止越权与回环。
---

# 飞书 / Lark 机器人

> **语言：** [English](./lark.md) · **简体中文**

CrewDesk 的飞书 / Lark 适配器（`apps/lark-bot`）与 Web 控制台投影同一份 SQLite `conversation_ledger`。手机上在飞书里发需求，回到电脑在 Web 点审批、预览 HTML 产物、进 Coding 终端，全程无缝接力。

## 接入步骤（`/channels`）

1. 在 **飞书开放平台** 或 **Lark Open Platform** 创建企业自建应用，开启机器人能力与长连接（WebSocket）事件订阅。
2. 打开 CrewDesk **System → Channels**（`/channels`）。
3. 选择品牌（**飞书 Feishu** 或 **Lark**），填入 `App ID` 与 `App Secret`，可点击页面内置的权限申请直达链接一键配齐收发消息权限。
4. 打开启用开关，确认连接状态指示变为在线。

## 发件人白名单（`allowed_senders`）

由于 CrewDesk 面向单人自托管模型，入站消息由严格白名单保护：

- 在 `agent.lark.allowed_senders` 中填入你的飞书 `open_id`；
- 不在白名单中的任何发件人消息都会在到达 Agent 前被直接丢弃；
- 机器人自身消息一律丢弃，杜绝消息回环；
- 白名单留空时采用 **默认拒绝（fail-closed）** 策略，绝不会向全员开放。

## 多端同步体验

- 在飞书发起的会话会立刻出现在 Web 控制台的 **Work sessions**（`/chat`）中。
- **把已有的 Web 会话绑定到飞书群**：在 Web 会话顶栏点击链接图标（**复制飞书 `/bind` 命令**），到任意已授权飞书群或群话题里发送 `@机器人 /bind <会话ID>`（也支持直接粘贴 Web 会话链接或 `chats://<id>`）。机器人会校验会话归属当前 Agent，将该话题绑定到已有会话并自动跳过历史消息防刷屏，此后两端新回复与审批卡实时双向同步。
- 提醒触发、审批结果与最终答复两端实时同步；飞书端严格只投递前台 PA 的答复，不会把后台 Worker 的工具日志刷屏到群里。
