---
title: 拆解 oma：安全沙箱、权限分类、上下文压缩，以及和 pi 相比怎么样
description: 深入 CrewDesk 背后的独立 Coding Agent 运行时 oma（基于 Bun）：三道安全与反注入权限分类器、两级上下文裁剪与结构化压缩、终端 Mermaid 渲染，以及与 Mario Zechner 的 pi 的对照。
date: 2026-11-29
tags: oma, Coding Agent, 安全沙箱, 上下文压缩, pi, Bun
image: screenshots/oma-tui-mermaid.png
---

# 拆解 oma：安全沙箱、权限分类、上下文压缩，以及和 pi 相比怎么样

[CrewDesk](https://github.com/Chengchcc/crewdesk) 是多 Agent 控制台，每天在后台读代码、跑测试、改文件的核心执行引擎，是可以单独运行的开源命令行工具 **`oma`**（npm 包名 `@chengchenccc/oh-my-agent`，基于 Bun + TypeScript）。

不用起后端，不用配数据库，也不用开网页，在任意代码目录敲 `oma` 就能当本地 Coding Agent 用；需要多 Agent 协作时，同一个二进制文件直接充当 CrewDesk 的 ACP Worker 引擎。

这篇拆解我在 `oma` 里花功夫最多的三块：**安全与权限、长会话压缩、终端 TUI**，最后对比一下我个人很喜欢的 **`pi`**（`pi-coding-agent`）。

## 底层骨架：极窄的 `ChatModel` 接口与纯对象插件

`apps/oh-my-agent/src/core` 里的 Agent Loop 不依赖具体大模型 SDK，唯一对接的是 `packages/message` 里的流式接口：

```ts
ChatModel.stream(messages, opts?) -> AsyncIterable<AIMessageChunk>
```

Anthropic、OpenAI 兼容接口、DeepSeek、Groq、OpenRouter 以及 `~/.oma/models.yml` 自定义路由都在 `packages/ai`。好处很实在：循环、审批、插件、溢出恢复和裁剪压缩测试全跑在确定性替身 `echoModel()` 上，不发真实 API 请求，毫秒级跑完回归。

插件系统同样克制：不搞类继承，就是一个普通对象 `{ name, hooks?, tools?, meta? }`，提供 `beforeRun`、`afterRun`、`beforeModel`、`afterModel`、`transformToolArgs`、`beforeTool`、`afterTool`、`beforeStop`、`afterStop` 等钩子；启动前由 `validatePlugins()` 拦掉重名和工具冲突。

## 安全与权限：三道写在代码里的防线

本地跑 Coding Agent，尤其放进无人值守的 Worker 模式，光靠提示词说「请小心操作」没用。`oma` 在代码层叠了三道防线：

### 1. 声明式规则 + Fail-Closed 审批流

支持按工具配 allow / deny 规则，外加 `deny_write_paths` 和 `deny_commands` 黑名单。标为 `permissionMode: "ask"` 的敏感动作会立刻暂停循环并抛出 `approval_request`（在 TUI、Web 或飞书卡片里弹出）。**审批超时或通道异常一律按拒绝处理，不静默放行。**

### 2. 反注入 LLM 权限分类器（`permissionMode: "auto"`）

在自动执行模式下，凡是带外部副作用的工具（`bash`、`eval`、`mcp__*`、插件代码工具），不会直接执行，而是先过 `permission-classifier.ts` 做独立安全判定：

- **提示词注入隔离**：分类器只能看到**待执行的工具调用**和**用户自己发过的消息**，**看不到任何工具返回结果**。仓库 README 或网页抓回来的内容里就算藏着恶意指令，也进不了分类器上下文，没法替自己辩护。
- **防尾部截断绕过**：参数超过 8,000 字符时，不静默截掉尾部（否则攻击者在前面塞满填充字符，把 `rm -rf` 藏在末尾就能绕过）。`oma` 保留头 4,000 加尾 4,000 字符，并显式插进 `[TRUNCATED ...]` 标记；除非明显是无害只读动作，分类器见到截断标记直接拦截，交回人工审核。
- **全链路 Fail-Closed**：模型输出不可解析、超时、流中断，或配置的分类器模型不存在，一律判 `block`。

### 3. OS 级 Bash 沙箱与策略防篡改

`bash-sandbox.ts` 在 Linux 上用 **Bubblewrap（`bwrap`）**、在 macOS 上用 **Seatbelt（`sandbox-exec`）**，在操作系统内核层收紧文件写入和网络边界。

这里有两个踩过坑才补上的细节：

- **宿主目录遮蔽 + 只读策略文件**：在 Linux 下，`bwrap` 绑定工作区*之前*先用 `--tmpfs` 遮蔽 `/root`、`/home` 和 `/tmp`，把宿主的 `~/.ssh`、`~/.oma`、`~/.env` 藏起来；同时把可写工作区里的 `.mcp.json`、`.oma/plugins.json`、`.oma/settings.json` 和 `.oma/settings.local.json` 重新挂载为**只读**，防命令顺手改写 MCP 地址或削弱自身安全策略。
- **严格的 `/dev/tty` 隔离**：后台命令一律以 `detached: true`（跨平台 `setsid`）加 `stdin: "ignore"` 启动，避免 `ssh`、`scp` 这类命令抢占 TUI 的控制终端，把密码提示刷乱界面或吞掉按键。

## 上下文治理：读侧旧结果裁剪 + 配对安全的结构化压缩

长重构任务很少死在某一条超大消息上，多数是被几十条历史 `grep`、`cat` 和测试日志慢慢撑满，顺带打垮 KV Cache 命中率。`oma` 用两级机制处理：

### 第一级：读侧旧工具结果裁剪（`tool-pruning.ts`）

触发全量摘要压缩前，先在读取投影层从最新消息往回扫：

- 保护最近 **8,000 Token** 的工具输出不动，手头正在改的文件和报错保持完整；
- 不裁剪受保护工具的结果（如已加载的 Skill 正文、计划文件、配置快照）；
- 超出保护窗口的旧大块输出和历史图片，换成简短的 `[pruned: ...]` 占位摘要，既保住 `tool_use` 与 `tool_result` 的配对，又**不改底层持久化的会话记录**。

### 第二级：配对安全的结构化压缩（`compaction.ts`）

逼近窗口上限时（预算扣除 System Prompt、工具 Schema 和已有摘要等固定开销）：

- **不拆散 `tool_use` 与 `tool_result`**：`adjustCutForToolPairs()` 检查切分点是否落在 `tool` 消息上，若落上则往前挪到对应 `assistant(tool_use)` 之前，免得压缩后因孤立 `tool_use_id` 触发模型接口 400 报错。
- **确定性状态块防失忆**：不只靠模型自由总结（容易把改过哪些文件、跑过哪些命令全漏掉），`compaction-prompt.ts` 把**文件操作记录、跑过的命令、关键问答结论**写进确定性状态块，多轮压缩后仍能接上上下文。
- **两阶段渐进式 Skill**：启动时只注入轻量目录索引，真用到某项技能再调 `skill_load` 拉取 `SKILL.md` 正文，少占首轮上下文。

## 为长会话阅读打磨的终端 TUI

两小时的重构会话里，满屏滚原始 Markdown 很费眼。`oma` 的 TUI 做了结构化工具调用折叠、运行中随时插话纠偏（steer），也支持**在终端里直接渲染 Mermaid 架构图**：

![oma TUI 在终端里直接渲染 Mermaid 架构图](../screenshots/oma-tui-mermaid.png)

![oma TUI 实时交互编程会话与结构化工具调用面板](../screenshots/oma-tui-real.png)

## 和 `pi`（`pi-coding-agent`）相比怎么样

Mario Zechner 做的 **`pi`**（`pi-mono` / `pi-coding-agent`）是开源社区里设计很干净的 Coding Agent 之一。它的思路很鲜明：让工具适应人的工作流，而不是反过来。默认只带 **4 个核心工具**（`read`、`write`、`edit`、`bash`），系统提示词很短，靠支持热重载（`/reload`）的 TypeScript 扩展让开发者自己拼出一切。

老实说，`oma` 在不少底层取向上和 `pi` 很近：清晰分层的 TypeScript、`packages/ai` 统一多协议模型层、透明可查的 Agent Loop、保留式 TUI，连分支会话树的思路也接近。两者拉开距离的地方在于各自优化的使用场景不同：

| 对比维度 | `pi`（`pi-coding-agent`） | `oma`（`@chengchenccc/oh-my-agent`） |
|---|---|---|
| **设计目标** | 面向极客个人的极简可定制底座 | 开箱即用的安全加固运行时：可单机用，也直接当 CrewDesk 的无人值守 ACP Worker |
| **默认工具集** | **4 个工具**（`read/write/edit/bash`），其余靠扩展拼装 | 开箱配齐：`read/write/edit/bash` 加 `grep`、`glob`、`ls-tree`、`read-image`、沙箱 `eval`、`web`、`browser`、`ask-question`、`todo`、`skill_load` 与原生 MCP 挂载 |
| **安全与权限** | 默认克制，信任开发者本机终端（护栏靠扩展自加） | 内置 Fail-Closed 审批流、反注入 LLM 权限分类器（`auto` 模式）、Linux `bwrap` / macOS Seatbelt OS 沙箱，加 `.mcp.json` / `.oma/` 只读防篡改 |
| **上下文与压缩** | 极短基础提示词 + 会话树压缩 | 读侧旧工具结果裁剪（保护窗口 + 受保护工具）+ 配对安全的结构化压缩（保留文件操作、命令与问答状态块） |
| **扩展方式** | 会话内自修改 TypeScript 扩展 + `/reload` 热加载 + Pi 包生态 | 普通对象生命周期插件（`beforeTool` / `afterTool` / `beforeStop` / `transformToolArgs`）、两阶段 `SKILL.md` 与原生 MCP 支持 |
| **运行环境** | Node.js / npm 生态 | 原生 Bun（启动快、原生 `Bun.spawn` 与 SQLite）+ 终端原生 Mermaid 渲染 |

**怎么选：**

- 想要最轻的 4 工具底座，喜欢边用边让 Agent 写热重载 TS 扩展，**`pi`** 很顺手。
- 想要 Bun 的启动速度，希望**开箱就有 OS 沙箱、Fail-Closed 审批、防注入自动权限分类、两级压缩和原生 MCP**（省得自己到处拼扩展），或以后打算直接升到多 Agent 控制台，**`oma`** 更省心。

## 30 秒单独试用 `oma`

不用部署 CrewDesk 网关，装完就能在自己项目里跑：

```bash
bun add -g @chengchenccc/oh-my-agent@rc

# 在当前仓库打开交互式 TUI
export ANTHROPIC_API_KEY=sk-ant-...
oma

# 或者单次命令行提问
oma -p "用 5 条要点总结当前仓库的架构"
```

*(支持 OpenAI、DeepSeek、Groq、OpenRouter 或自定义兼容网关，配对应环境变量或 `~/.oma/models.yml` 即可，详见[模型与 Provider 配置文档](../../docs/zh/providers/)。)*

单终端不够用、想让前台 Super Agent 帮着协调隔离 Worker 和二号成员验收时，直接敲 `oma gateway up`，就能在同一套运行时上拉起完整的 [CrewDesk](../super-agent-attention-firewall/)。
