---
title: 多 Agent 开发的真正瓶颈是人的注意力：从 DeepSeek SuperAgent 原型到代码级注意力防火墙
description: 同时跑 3 到 5 个 Coding Agent 时，最先耗干的不是 Token 而是人的注意力。从 DeepSeek SuperAgent 原型出发，复盘为什么提示词管不住前台、怎么在代码层做角色隔离与二号成员验收，以及单机 Bun + SQLite 架构的真实取舍与边界。
date: 2026-12-01
tags: 架构设计, Super Agent, DeepSeek, 注意力管理
image: screenshots/social-preview.png
---

# 多 Agent 开发的真正瓶颈是人的注意力：从 DeepSeek SuperAgent 原型到代码级注意力防火墙

之前看 DeepSeek 开源的 **SuperAgent 研究原型**（`dsh-superagent`），里面有一句话让我停下来想了很久：

> *"Take as little human attention as possible, and give as much value as possible."*（尽量少占人的注意力，尽量多交付价值。）

那会儿大家还在比基准分数和上下文窗口长度，这个原型点出的却是一个更切身的瓶颈：**同时开 3 到 5 个并行 Coding Agent 会话，上下文很快串在一起，最先吃不消的不是 Token 账单，而是人的注意力。** 它给出的原型思路是拆成两层，即常驻 Router 加一次性 Worker：Router 挂在协作入口上过滤噪音、判断意图，真要干活再拉起隔离的 Worker，干完只报结果。

我自己每天同时跑几个 Coding Agent，深有同感。但要把一个研究原型做成每天能用的控制台，很快会撞上四个躲不开的工程问题：

1. **只靠提示词管前台，迟早会漏。** 只要陪你聊天的 Agent 手里还有 `bash` 和写文件工具，随口讨论方案时总有一次会误判意图，顺手把仓库改脏。
2. **并行干完活，验收还是压在人身上。** 五个 Worker 同时交差，如果没有前置交叉核验，人只是从「自己写代码」变成「同时审五个不知测没测过的 diff」。
3. **静默改配置会直接坏掉信任。** Agent 若能背着人改权限、改定时工作流，或者审批超时后自动放行高危命令，人还得一直盯着，省下的注意力又还回去了。
4. **把终端日志搬进网页，噪音不会自己消失。**

这篇笔记记录我在 [CrewDesk](https://github.com/Chengchcc/crewdesk) 里针对这四个问题落下的几条代码级边界，以及选择单机架构后需要接受的现实局限。

## 一、把角色边界写进工具注册层，不靠提示词自觉

最立竿见影的一刀，是在工具注册层把协调者和执行者拆开：

- **前台协调者（PA）**：只负责和人对话、把目标整理成可追踪的事项（Requirement）、按能力挑 Worker 派单、优先翻事项记录和 Git Wiki 替 Worker 答常规疑问，并把长期经验整理进 Wiki。**它在代码层压根没有 `bash`、`read`、`write`、`edit`、`eval` 这些执行工具。**
- **后台执行者（Worker）**：Coder、Reviewer、Researcher 等，各自跑在独立子会话和独立 Git 工作区里。

我在真机测试里总结出一条很简单的判据：能靠本段对话直接回答的是聊天，凡是需要看对话之外任何东西（代码、文件、网页、服务）的全是干活。因为前台物理上没有读文件和跑命令的工具，「我去看看」这句话在工具层直接不成立，主对话里从此不再刷满编译报错和重试日志，随口聊设计也不用担心误伤仓库。

## 二、把「该不该打扰人」收进四条确定性护栏

光把前台和后台拆开还不够，还得解决 Worker 卡壳、交差和改配置时的噪音与风险：

1. **统一待决收件箱（`/today`）与安静交接。** 不再挨个点开十个会话看谁卡住了。PA 与 Worker 之间的内部来回默认静默，不往飞书群弹刷屏通知；只有真正需要人拍板的审批卡、追问卡和进行中目标，才会汇总到 `/today`。
2. **先查资料，再问人；高危审批默认 Fail-Closed。** Worker 遇到疑问先找 PA，如果事项记录或 Git Wiki 里已有答案，PA 直接答掉不惊动人。真正需要人拿主意的问题落成持久化问答卡；涉及高危 Shell 或文件修改的审批卡，超时或通道异常一律按拒绝处理，不静默放行。
3. **二号成员交付门（Two-Agent Delivery Gate）。** Worker 的 `project_push` 在代码层限定只能推 `agent/<runId>` 分支，推 `main` 或 `master` 直接拒掉。在第二个独立 Worker（如 Reviewer）审完 diff 并跑完校验前，交付物会自动标成「未经核验」，把人的精力留给过过一遍筛子的改动。
4. **高风险配置「提议 ≠ 保存」。** 修改成员权限、项目绑定、含 `script` 代码或 `cron` 定时触发器的工作流时，不静默落库，先返回逐字段可对比的 Proposal 卡片（成员提示词改动还会先过 Eval 回归门禁），人点采纳才生效。

![CrewDesk Today 收件箱：待决审批、进行中目标与团队成员状态](../screenshots/today.png)

![CrewDesk 对话控制台：内嵌交付门禁报告与二号成员核验状态](../screenshots/chat.png)

## 三、为什么选单机 Bun + SQLite，以及它的诚实边界

为了让个人和小团队两分钟就能在自己机器上跑起来，我刻意避开了 Docker Compose、Postgres 和 Redis，整套后端只靠 **单机 Bun + 单个 SQLite 文件（WAL 模式）**：

![CrewDesk 系统架构图：多端入口、Elysia + SQLite WAL 控制面、ACP 子进程边界、无执行权限前台与后台隔离工作区](../screenshots/crewdesk-architecture-zh.svg)

几个关键取舍：
- **单一账本、多端投影**：Web、飞书交互卡片和终端工作区全读同一份 SQLite 账本，经 WebSocket 实时同步；代码目录（`~/.oma/gateway/`）和状态目录（`~/.oma/gateway-data/`）分开，升级不碰历史数据。
- **一次性子进程执行边界（ACP）**：每次 Agent Run 经统一 stdio ACP 协议拉起独立子进程，下发仅限本次 Run 有效的临时 MCP 令牌，跑完即回收。

但这条路线也有两条必须提前说清的边界：
- **单机扩展上限**：单 SQLite 文件天然面向个人和小团队自托管，单写者模型简单可靠，但不是为了承载几百人共享的多副本高并发集群。
- **多引擎成熟度现状**：虽然 ACP 边界上已经接了 `oma`、Claude Code、`pi`、`omp` 四个引擎，但**目前每天在线上跑通并反复打磨的，只有内置的 [`oma`](../oma-coding-agent-runtime/) 引擎。** 另外三个仍属实验接入，还没经过大规模真机回归，如果你刚好在用，欢迎实测反馈。

如果想在本地两分钟试跑（MIT 开源）：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up
```

启动后打开 `http://127.0.0.1:3001/login`，用终端打印的密码登录即可。

---

**延伸阅读：**
- [Open Loop 与 Closed Loop：从 Loop Engineering 看 Workflow 和 Super Agent 的边界](../workflow-vs-super-agent/)
- [拆解 `oma`：安全沙箱、反注入权限分类、长会话压缩，以及和 `pi` 相比怎么样](../oma-coding-agent-runtime/)
- [LLM Wiki 与 Agent 知识管理：保留适用语境、使用中纠错，以及召回与维护的边界](../llm-wiki-vs-rag-memory/)
