---
title: 从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构
description: DeepSeek 开源的 SuperAgent 原型点出了多 Agent 开发的真实瓶颈：人的注意力。本文聊我如何把这个思路做成日常可用的系统，包括代码级权限隔离、六道注意力防线和单机架构取舍。
date: 2026-12-01
tags: 架构设计, Super Agent, DeepSeek, 注意力管理, CrewDesk
image: screenshots/social-preview.png
---

# 从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构

之前看 DeepSeek 开源的 **SuperAgent 研究原型**（`dsh-superagent`），里面有一句话让我停下来想了很久：

> *"Take as little human attention as possible, and give as much value as possible."*（尽量少占人的注意力，尽量多交付价值。）

当时大家还在比基准分数、比上下文长度，DeepSeek 这个原型指出了一个更切身的问题：**一个工程师同时盯 3 到 5 个并行 Agent 会话，上下文很快串在一起，精力先耗干。** 原型把架构拆成两层，即**常驻 Router + 一次性 Worker**：Router 挂在 GitHub、飞书这类入口上过滤噪音、判断意图，真要干活时再拉起隔离的 Worker，干完只汇报结果，不反复打扰人。

这个判断很准。我自己每天同时跑几个 Coding Agent，最先吃不消的也确实不是 Token，而是注意力。

但要把研究原型做成每天能用的控制台，马上会碰到四个绕不开的问题：

1. **只靠提示词管前台，迟早会漏。** 只要陪你聊天的 Agent 手里还有 `bash` 和写文件权限，随口讨论方案时总有一次会误判意图，顺手把仓库改脏。
2. **并行干完活，验收还是压在人身上。** 五个隔离 Worker 同时交差，如果没有前置核验，人只是从「写代码」变成「同时审五个不知道测没测过的 diff」。
3. **静默改配置会坏掉信任。** 如果 Agent 能背着人改团队权限、改工作流，或者超时自动放行高危命令，人还得一直盯着，省下来的注意力又还回去了。
4. **把终端日志搬进网页看板，噪音不会自己消失。**

[CrewDesk](https://github.com/Chengchcc/crewdesk) 沿着 DeepSeek SuperAgent 的「注意力管理」主线，针对这四个问题一步步搭起来。

## 注意力管理：六道写进代码的防线

在 CrewDesk 里，注意力管理落在六套具体机制上：

### 1. PA 注意力防火墙：前台不挂执行工具

我在工具注册层把两类角色分开：

- **前台 Super Agent（超级助理 PA）**：负责和人对话、把想法整理成可追踪的事项（Requirement）、按能力挑 Worker 派单、优先翻事项记录和 Git Wiki 替 Worker 答常规疑问，并把长期经验整理进 Wiki。
- **后台专职 Worker**（Coder、Reviewer、Researcher 等）：在独立子会话和独立 Git 副本里干活。

关键规则写在代码里：**前台 PA 压根没有 `bash`、`read`、`write`、`edit`、`eval` 这些执行工具。** 想偷看代码或顺手改两行都做不到。主对话里不再刷满编译报错和重试日志，随口聊设计也不用担心误改仓库。

### 2. `/today` 待决收件箱

不用挨个点开十个历史对话看谁卡住了。`/today` 只汇总真需要人拍板的东西：待审批门禁、待回答的 Ask 问答卡、进行中的目标事项、最近会话和团队状态。

![CrewDesk Today 收件箱：待决审批、进行中目标与 PA + Worker 团队成员一览](../screenshots/today.png)

### 3. 持久化 Ask 问答卡 + Fail-Closed 审批

Worker 卡壳时先问 PA。事项文档或 Git Wiki 里已有答案，PA 直接答掉，不弹窗、不发飞书。只有真需要人拿主意的问题，才会变成持久化 Ask 问答卡；高危 Shell 或文件操作走 **Fail-Closed 审批卡**，超时默认拒绝，不静默放行。

### 4. 二号成员交付门（Two-Agent Delivery Gate）

Worker 的 `project_push` 在代码层限定只能推 `agent/<runId>` 分支，推 `main` 或 `master` 直接拒掉。在第二个独立 Worker（如 Reviewer）审完 diff 并核验测试前，后端会自动给这次交付打上「未经核验」标记。人只需把注意力花在经过交叉核验的改动上。

![CrewDesk 对话控制台：内嵌 HTML 交付门禁报告与二号成员核验状态](../screenshots/chat.png)

### 5. 分级治理（「提议 ≠ 保存」）与 Eval 回归门禁

团队配置、项目绑定、工作流 DAG 和自动调优补丁都能在对话里操作（11 个按角色分流的 Skill 加单次 Run 临时令牌的 Product MCP）。高风险改动（成员与项目配置、含 `script` 代码或 `cron` 触发器的工作流）不会静默落库，而是先返回逐字段可对比的 **Proposal 卡片**（成员变更还会先过 Eval 回归门禁），人点 Save 才生效；纯声明式 SOP 则在 `<dataDir>/workflows/` 的 Git 留痕下直接保存，随时可回滚。

### 6. 安静交接（Quiet Handoffs）与 AI 健康摘要

在飞书和 Web 端，PA 与 Worker 之间的内部来回默认静默，不会每走一步就弹消息；在可观测面板 `/system` 里，**AI 健康摘要**直接挑出整个时间窗里的 Top 1–3 条主要异常，并扣除人工审批等待时间算纯执行耗时，不用肉眼翻日志。

## 整体系统架构

为了把个人和小团队的自托管成本压低，CrewDesk 没上 Docker Compose、Postgres 和 Redis，整套系统只靠**单机 Bun 加单个 SQLite 文件（WAL 模式）**：

![CrewDesk 系统架构图：入口层、Elysia + SQLite WAL 控制面、ACP 子进程边界、前台无执行权限 PA、后台隔离车间与共享 Git Wiki](../screenshots/crewdesk-architecture-zh.svg)

### 几个关键取舍

- **单一账本、多端同步**：Web 控制台、飞书交互卡片、终端工作区全投影自同一份 SQLite 账本，经 AHP WebSocket 实时推送。代码目录（`~/.oma/gateway/`）和状态目录（`~/.oma/gateway-data/`）分开存放，升级不碰历史数据。
- **一次性子进程执行边界（ACP）**：每次 Agent Run 经统一 stdio ACP 协议拉起独立子进程，拿到仅限本次 Run 有效的临时 MCP Token，运行结束即回收。
- **多引擎接入现状**：虽然 ACP 边界上已经接了 `oma`、Claude Code、`pi`、`omp` 四个引擎的代码，但**实话实说，目前每天在线上跑通并反复打磨的，只有内置的 [`oma`](../oma-coding-agent-runtime/) 引擎。** 另外三个仍属实验接入，还没过大规模真机回归；如果你刚好在用，欢迎实测并提 Issue 或 PR。

## 两行命令在本地跑起来

CrewDesk 用 MIT 协议开源，单机两分钟就能起起来：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up
```

启动后打开 `http://127.0.0.1:3001/login`，用终端打印的密码登录即可。接下来可以继续看 [Workflow 还是 Super Agent？同一棵会话树上的「手动驾驶」与「L3 自动驾驶」](../workflow-vs-super-agent/)（ADR 0086 如何把确定性工作流装进 PA 的同一棵会话树），或者看后台干活的独立 Coding Agent 运行时：[拆解 oma：安全沙箱、权限分类、上下文压缩，以及和 pi 相比怎么样](../oma-coding-agent-runtime/)。
