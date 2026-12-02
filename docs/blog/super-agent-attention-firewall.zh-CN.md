---
title: 从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构
description: DeepSeek 开源的 SuperAgent 原型戳中了多 Agent 开发最真实的瓶颈——人的注意力。这篇聊聊我们如何把这个思路做成每天能用的系统：代码级权限隔离、六层注意力防线与单机架构设计。
date: 2026-12-02
tags: 架构设计, Super Agent, DeepSeek, 注意力管理, CrewDesk
image: screenshots/social-preview.png
---

# 从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构

之前看到 DeepSeek 开源的 **SuperAgent 研究原型**（`dsh-superagent`）时，里面有句话让我停下来想了很久：

> *"Take as little human attention as possible, and give as much value as possible."*（尽可能少地消耗人的注意力，尽可能多地交付价值。）

那会儿大家还在卷基准分数、卷上下文长度，DeepSeek 这个原型直接指出了一个更近、更痛的墙：**一个工程师同时盯 3 到 5 个并行 Agent 会话，上下文就开始打架，精力很快耗干。** 它给出的原型思路是把架构拆成两层——**常驻 Router + 一次性 Worker**：Router 挂在 GitHub、飞书这类协作入口上过滤噪音、判断意图，真正要干活时再拉起隔离的 Worker，干完只汇报结果，不反复打扰人。

这个判断非常准。我自己每天同时跑几个 Coding Agent 时，最先撑不住的也确实不是 Token，而是注意力。

但当你真想把一个研究原型做成每天能住进去干活的控制台，马上会撞上四个绕不开的问题：

1. **只靠提示词约束前台，迟早会漏。** 只要和你聊天的那个 Agent 手里还有 `bash` 和写文件权限，随口讨论方案时总有一次它会误判意图，顺手把仓库改脏。
2. **并行干完活，验收还是压在人身上。** 五个隔离 Worker 同时交差，如果没有前置核验，你只是从“写代码”变成了“同时审五个不知道测没测过的 diff”。
3. **静默改配置会直接摧毁信任。** 如果 Agent 能背着你改团队权限、改工作流、或者超时自动放行高危命令，你还是得盯着它看，省下来的注意力又还回去了。
4. **把终端日志搬进网页仪表盘，噪音并没有消失。**

[CrewDesk](https://github.com/Chengchcc/crewdesk) 就是沿着 DeepSeek SuperAgent 的「注意力管理」主线，针对这四个真实问题一步步长出来的。

## 注意力管理：六道写进代码的防线

在 CrewDesk 里，注意力管理不是一句口号，而是六套落到代码层和交互层的具体机制：

### 1. PA 注意力防火墙：物理剥夺前台的执行工具

我们在工具注册层把角色硬切开：

- **前台 Super Agent（超级助理 PA）**：只负责和你对话、把想法落成可追踪的事项（Requirement）、按能力挑 Worker 派单、优先翻事项记录和 Git Wiki 替 Worker 解答常规疑问，并把长期经验沉淀进 Wiki。
- **后台专职 Worker**（Coder、Reviewer、Researcher 等）：在独立子会话和独立 Git 副本里干活。

最关键的一条规则写死在代码里：**前台 PA 物理上没有 `bash`、`read`、`write`、`edit`、`eval` 这些执行工具。** 它想偷看代码或顺手改两行都做不到。结果很直接：主对话彻底告别满屏编译报错和工具重试日志，随口聊设计也不怕误伤仓库。

### 2. `/today` 待决收件箱

你不用挨个点开十个历史对话看谁卡住了。`/today` 只聚合真正需要人拍板的东西：待审批门禁、待回答的 Ask 问答卡、进行中的目标事项、最近会话和团队状态。

![CrewDesk Today 收件箱：待决审批、进行中目标与 PA + Worker 团队成员一览](../screenshots/today.png)

### 3. 持久化 Ask 问答卡 + Fail-Closed 审批

Worker 卡壳时先找 PA。如果事项文档或 Git Wiki 里已经有答案，PA 直接答掉，不弹窗、不发飞书通知。只有真正需要人类拿主意的问题，才会变成持久化 Ask 问答卡；高危 Shell 或文件动作则走 **Fail-Closed 审批卡**——超时默认拒绝，绝不静默放行。

### 4. 二号成员交付门（Two-Agent Delivery Gate）

Worker 的 `project_push` 在代码层被锁死只能推 `agent/<runId>` 分支（推 `main`/`master` 直接拒绝）。在第二个独立 Worker（比如 Reviewer）审完 diff 并核验测试之前，后端会自动给这次交付打上「未经核验」标记。人只需要把注意力花在经过交叉核验的交付物上。

![CrewDesk 对话控制台：内嵌 HTML 交付门禁报告与二号成员核验状态](../screenshots/chat.png)

### 5. 「提议 ≠ 保存」与 Eval 回归门禁

在 CrewDesk 里，连团队配置、项目绑定、工作流 DAG 和自动调优补丁都可以直接通过对话操作（11 个按角色分流的 Skill + 单次 Run 级临时令牌的 Product MCP）。但任何修改都不会静默落库，一律先返回逐字段可对比的 **Proposal 卡片**（成员变更还会过 Eval 回归门禁），由你点 Save 才生效。

### 6. 安静交接（Quiet Handoffs）与零日志 AI 健康摘要

在飞书和 Web 端，PA 与 Worker 之间的内部来回默认静默，不会每跑一步就弹消息轰炸；在可观测面板 `/system` 里，**AI 健康摘要**会把整个时间窗压缩成 Top 1–3 条高价值异常（并且剔除等待人类审批的时长来算真实耗时），不需要你肉眼翻日志。

## 整体系统架构

为了把个人和小团队的自托管成本压到最低，CrewDesk 刻意放弃了 Docker Compose、Postgres 和 Redis，整套系统只依赖**单机 Bun + 单个 SQLite 文件（WAL 模式）**：

```text
+-------------------------------------------------------------------+
|  L1: 交互入口层 (Surfaces)                                         |
|  Web 控制台 (Next.js)  |  飞书 / Lark Bot  |  oma TUI / Coding     |
+-------------------------------------------------------------------+
                    |  HTTP + AHP WebSocket (/ws/ahp，一次性 Ticket)
                    v
+-------------------------------------------------------------------+
|  L2: 产品控制面 (Elysia + SQLite WAL，33 张表)                     |
|  - 统一对话账本 (Conversation Ledger，唯一事实源 + 分支投影)        |
|  - 事项 Requirement、Fail-Closed 审批、二号成员交付门              |
|  - Workflow DAG 引擎、定时提醒、Functional Evals 与 Auto-Tune      |
|  - 单 Run 作用域 Product MCP Server（结单即吊销 Bearer Token）     |
+-------------------------------------------------------------------+
                    |  L3: ACP stdio 子进程边界
          +---------+-----------------------------------+
          |                                             |
          v                                             v
+-----------------------------+     +-------------------------------+
|  前台：Super Agent (PA)      |     |  后台：隔离车间 (Workers)      |
|  - 物理禁用 bash / 写 / 读   |     |  Coder / Reviewer / Researcher|
|  - 仅挂载 Product MCP 工具   |     |  - 按事项分配独立 Git 副本     |
|  - 查/写共享 Git Wiki        |     |  - 仅允许推 agent/<runId>      |
|                             |     |  - OS 沙箱 + 路径/命令黑名单   |
+-----------------------------+     +-------------------------------+
                                                    |
                                                    v
                                    +-------------------------------+
                                    |  共享 Git-Backed Wiki         |
                                    |  （带来源引用的长期团队记忆）   |
                                    +-------------------------------+
```

### 几个关键的架构取舍

- **单一账本、多端实时同步**：Web 控制台、飞书交互卡片、终端工作区全投影自同一份 SQLite 账本，通过 AHP WebSocket 实时推流。代码目录（`~/.oma/gateway/`）和状态目录（`~/.oma/gateway-data/`）严格分离，升级不碰历史数据。
- **一次性子进程执行边界（ACP）**：每次 Agent Run 通过统一的 stdio ACP 协议拉起独立子进程，拿到只对本次 Run 有效的临时 MCP Token，运行结束即回收。
- **关于多引擎接入的坦诚说明**：虽然 ACP 边界上已经接了 `oma`、Claude Code、`pi`、`omp` 四个引擎的代码，但**必须实话实说——目前真正在线上天天实战跑通、打磨到位的，是我们自研内置的 [`oma`](../oma-coding-agent-runtime/) 引擎。** 另外三个引擎目前属于实验性接入，还没经过大规模实机回归；如果你刚好在用其中某个引擎，非常欢迎实测并提 Issue/PR。

## 两行命令在本地跑起来

CrewDesk 采用 MIT 协议开源，单机两分钟就能启动：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up
```

启动后打开 `http://127.0.0.1:3001/login`，用终端打印的密码登录即可。如果你想继续了解后台干活的独立 Coding Agent 运行时——包括它的 OS 沙箱、反注入权限分类器、两级上下文压缩，以及和 `pi` 相比的异同——可以接着读下一篇：[拆解 oma：安全沙箱、权限分类、上下文压缩，以及和 pi 相比怎么样](../oma-coding-agent-runtime/)。
