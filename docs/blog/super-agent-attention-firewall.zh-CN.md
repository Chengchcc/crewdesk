---
title: 为什么我们从代码层剥夺了前台 Super Agent 的 Bash 与写文件权限
description: 同时跑几个 Coding Agent 时，最先撑不住的不是 Token，而是人的注意力。聊聊 CrewDesk 为什么把前台超级助理与后台隔离车间做成硬隔离。
date: 2026-12-02
tags: 架构设计, Super Agent, 注意力管理, CrewDesk
image: screenshots/social-preview.png
---

# 为什么我们从代码层剥夺了前台 Super Agent 的 Bash 与写文件权限

刚开始同时跑三四个 Coding Agent 的时候，我以为最先卡脖子的是 Token 费用或者模型智商。跑了一周发现都不是——最先崩掉的是我自己的注意力。

四个终端标签页同时滚工具日志，好几个改动混在同一份代码目录里；有时候只是在聊天里随口讨论一句方案，Agent 误以为要开工，顺手就把仓库改乱了；等它干完活，我还要花二十分钟翻日志，搞清楚测试到底跑没跑过。

很多多 Agent 框架试图靠写更长的 System Prompt 来约束行为。但我踩过几次坑之后很确定：**只要和你聊天的那个 Agent 手里握着 `bash` 和 `write`，迟早会有一次理解偏差把仓库改脏，把对话刷满报错日志。**

所以在 [CrewDesk](https://github.com/Chengchcc/crewdesk) 里，我把这条边界从提示词搬进了代码。

## 硬隔离：前台只管注意力，车间才准动代码

CrewDesk 在工具注册层把团队拆成两类角色：

1. **前台 Super Agent（超级助理 PA）**：专门和你对话，把口头想法整理成可追踪的事项（Requirement），派给合适的专职 Worker；Worker 遇到常规问题时，PA 优先翻事项记录和 Git Wiki 帮它答掉，只有真正需要人拍板的事才推到你面前。
2. **后台专职 Worker**（Coder、Reviewer、Researcher 等）：在独立的子会话和独立的 Git 副本里干活。

最关键的一条约束只有一句话：**前台 PA 在物理上没有任何执行工具——没有 `bash`，没有 `read`/`write`/`edit`，也没有 `eval`。**

它既不能偷偷去翻你的仓库，也不能自己顺手改两行代码。只要涉及真实代码工作，它必须建事项、派给 Worker 去隔离副本里跑。这个看似“自断手脚”的限制，反而带来了三个非常实在的变化：

- **主对话终于干净了。** 编译报错、单测重试、几十条 grep 输出全留在 Worker 的子会话里，不再淹没你和 PA 的讨论。
- **随口聊方案再也不会误改仓库。** 你可以放心跟 PA 反复推敲边界条件，确认清楚了再派单。
- **每次改动都有明确归属。** 每个 diff 都对应一条 Worker Run、一条独立的 `agent/<runId>` 分支和一条事项记录。

![CrewDesk Today 收件箱：待决审批、进行中目标与 PA + Worker 团队成员一览](../screenshots/today.png)

## 一条需求怎么跑完，而不需要你一直盯着

一个典型任务在 CrewDesk 里走五步，所有状态落在同一份 SQLite 账本里，Web 控制台和飞书卡片实时同步：

1. **跟 PA 说目标**：比如“给支付回调加上原子幂等校验，写完让安全审查员复核一遍”。
2. **建事项并派单**：PA 把目标、约束和验收标准记进 Requirement，把实现任务派给隔离 Git 副本里的 Coder。
3. **消化噪音，只放行硬门禁**：Worker 卡壳时先找 PA；文档或 Wiki 里已有答案的，PA 直接回复不打扰你。真正拿不准的产品取舍，或者高危 Shell/文件动作，才会推成持久化问答卡或 **Fail-Closed 审批卡**（超时默认拒绝，不静默放行）。
4. **二号成员交付门**：Worker 只能推 `agent/<runId>` 分支（代码层直接拒绝推送 `main`/`master`）。在第二个 Worker 独立审完 diff 并核验测试前，后端会自动给这次交付打上「未经核验」标记。
5. **经验沉淀进 Git Wiki**：做过的架构取舍、排过的线上坑会带来源引用写进共享 Git Wiki，而不是沉在聊天记录里过两天就忘。

![CrewDesk 对话控制台：内嵌 HTML 交付门禁报告与二号成员核验状态](../screenshots/chat.png)

## 为什么坚持单机 Bun + SQLite，以及对 ACP 多引擎的实话实说

项目早期我也纠结过要不要上 Docker Compose、Postgres 和 Redis。后来想明白一件事：CrewDesk 面向的是个人开发者或小团队自托管，每多一个中间件，安装门槛就翻一倍。最后干脆压成**单机 Bun + 单个 SQLite 文件（WAL 模式）**，代码目录（`~/.oma/gateway/`）和数据目录（`~/.oma/gateway-data/`）完全分开，升级不碰历史数据。

底层执行协议上，后端通过统一的 stdio ACP 子进程边界驱动 Worker。这里必须跟大家说句实话：**目前真正每天在实战里跑通、经受过大量真实任务考验的，是我们自研内置的 [`oma`](../oma-coding-agent-runtime/) 引擎。** Claude Code、`pi`、`omp` 虽然已经按 ACP 边界接进了代码，但都还没经过完整的实机端到端验证，目前明确属于实验状态。如果你刚好在用其中某个引擎，很欢迎一起测、直接提 Issue 或 PR。

## 两行命令在本地跑起来

CrewDesk 使用 MIT 协议开源，单机两分钟就能拉起：

```bash
curl -fsSL https://raw.githubusercontent.com/Chengchcc/crewdesk/master/scripts/install.sh | OMA_VERSION=rc sh
oma gateway up
```

启动后打开 `http://127.0.0.1:3001/login`，用终端打印的初始密码登录即可。如果你更关心底层的单机 Coding Agent 怎么设计，可以接着看下一篇：[拆解 oma：用 Bun 从零写一个独立的 Coding Agent 运行时与 TUI](../oma-coding-agent-runtime/)。
