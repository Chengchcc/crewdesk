---
title: 拆解 oma：安全沙箱、权限分类、上下文压缩，以及和 pi 相比怎么样
description: 深入 CrewDesk 背后的独立 Coding Agent 运行时 oma（基于 Bun）：三层安全与反注入权限分类器、两级上下文裁剪与结构化压缩、终端 Mermaid 渲染，以及与 Mario Zechner 的 pi 的坦诚对比。
date: 2026-11-30
tags: oma, Coding Agent, 安全沙箱, 上下文压缩, pi, Bun
image: screenshots/oma-tui-mermaid.png
---

# 拆解 oma：安全沙箱、权限分类、上下文压缩，以及和 pi 相比怎么样

[CrewDesk](https://github.com/Chengchcc/crewdesk) 是多 Agent 控制台，但每天在后台真正读代码、跑测试、改文件的核心执行引擎，是我们可以完全独立运行的开源命令行工具 **`oma`**（npm 包名 `@chengchenccc/oh-my-agent`，基于 Bun + TypeScript）。

不需要启动后端，不需要数据库，也不需要打开网页，在任意代码目录里敲 `oma` 就能当本地 Coding Agent 用；等哪天需要多 Agent 团队协作时，同一个二进制文件直接作为 CrewDesk 的 ACP Worker 引擎跑起来。

这篇重点拆解我们在 `oma` 里最下功夫的三块工程细节——**安全与权限、长会话压缩、终端 TUI**——最后也坦诚对比一下我个人非常喜欢的 **`pi`**（`pi-coding-agent`）。

## 底层骨架：极窄的 `ChatModel` 契约与纯对象插件

`apps/oh-my-agent/src/core` 里的 Agent Loop 对具体大模型 SDK 零依赖，唯一的对接面是 `packages/message` 里的流式接口：

```ts
ChatModel.stream(messages, opts?) -> AsyncIterable<AIMessageChunk>
```

Anthropic、OpenAI 兼容接口、DeepSeek、Groq、OpenRouter 以及 `~/.oma/models.yml` 自定义路由全在 `packages/ai`。好处非常实在：整套循环、审批、插件、溢出恢复和裁剪压缩测试全跑在确定性替身 `echoModel()` 上，不发一条真实 API 请求，毫秒级跑完回归。

插件系统同样克制：不搞类继承，就是一个普通对象 `{ name, hooks?, tools?, meta? }`，提供 `beforeRun` / `afterRun`、`beforeModel` / `afterModel`、`transformToolArgs` / `beforeTool` / `afterTool`、`beforeStop` / `afterStop` 这些明确钩子；启动前由 `validatePlugins()` 拦截重名和工具冲突。

## 安全与权限：三道写死在代码里的防线

本地跑 Coding Agent——尤其是把它放进无人值守的 Worker 模式——只靠提示词喊“请小心操作”是没用的。`oma` 在代码层叠了三道防线：

### 1. 声明式规则 + Fail-Closed 审批流

支持针对工具配置 allow / deny 规则，外加 `deny_write_paths` 和 `deny_commands` 黑名单。凡是标为 `permissionMode: "ask"` 的敏感动作，循环会立刻暂停并抛出 `approval_request`（在 TUI、Web 或飞书卡片里呈现）。**只要审批超时或通道异常，一律按拒绝处理，绝不静默放行。**

### 2. 反注入 LLM 权限分类器（`permissionMode: "auto"`）

在自动执行模式下，凡是会产生外部副作用的工具（`bash`、`eval`、`mcp__*`、插件代码工具），不会直接放行，而是经过 `permission-classifier.ts` 做一次独立安全判定：

- **严格防提示词注入隔离**：分类器只能看到**待执行的工具调用**和**用户自己发过的消息**，**永远看不到任何工具返回结果**。也就是说，哪怕仓库 README 或网页抓回来的内容里藏了恶意指令，也根本进不了分类器的上下文，没法替自己辩护。
- **杜绝尾部截断绕过**：参数超过 8,000 字符时，绝不静默丢掉尾部（否则攻击者只要在前面塞满填充字符，把 `rm -rf` 藏在末尾就能绕过）。`oma` 会保留头 4,000 + 尾 4,000 字符，并显式插入 `[TRUNCATED ...]` 标记；除非明显是无害只读动作，分类器看到截断标记直接拦截，交回人工审核。
- **全链路 Fail-Closed**：模型输出不可解析、超时、流中断、或者配置的分类器模型不存在，一律判定为 `block`。

### 3. OS 级 Bash 沙箱与策略防篡改

`bash-sandbox.ts` 支持在 Linux 用 **Bubblewrap (`bwrap`)**、在 macOS 用 **Seatbelt (`sandbox-exec`)** 在操作系统内核层收紧文件写入和网络边界。

这里面有两个踩过真坑才补上的细节：

- **宿主目录遮蔽 + 只读策略文件**：在 Linux 下，`bwrap` 会在绑定工作区*之前*先用 `--tmpfs` 遮蔽 `/root`、`/home` 和 `/tmp`，把宿主的 `~/.ssh`、`~/.oma`、`~/.env` 彻底藏起来；同时把可写工作区里的 `.mcp.json`、`.oma/plugins.json`、`.oma/settings.json` 和 `.oma/settings.local.json` 重新挂载为**只读**——防止命令顺手改写 MCP 地址或削弱自己的安全策略。
- **严格的 `/dev/tty` 隔离**：后台命令一律以 `detached: true`（跨平台 `setsid`）+ `stdin: "ignore"` 启动，彻底避免 `ssh`/`scp` 这类命令抢占 TUI 的控制终端、把密码提示刷烂界面或吞掉编辑器按键。

## 上下文治理：读侧旧结果裁剪 + 配对安全的结构化压缩

长重构任务很少死在某一条超大消息上，绝大多数是被几十条历史 `grep`、`cat` 和测试日志慢慢撑爆，顺带把 KV Cache 命中率打崩。`oma` 用两级机制处理：

### 第一级：读侧旧工具结果裁剪（`tool-pruning.ts`）

在触发全量摘要压缩之前，先在读取投影层从最新消息往回扫描：

- 保护最近 **8,000 Token** 的工具输出不动，保证手头正在改的文件和报错完整可见；
- 永远不裁剪受保护工具的结果（比如已加载的 Skill 正文、计划文件、配置快照）；
- 超出保护窗口的旧大块工具输出和历史附带图片，替换成简短的 `[pruned: ...]` 占位摘要，既保住 `tool_use` / `tool_result` 的配对关系，又**不修改底层持久化的会话记录**。

### 第二级：配对安全的结构化压缩（`compaction.ts`）

真正逼近窗口上限时（预算计算扣除了 System Prompt、工具 Schema 和已有摘要等固定开销）：

- **绝不拆散 `tool_use` 与 `tool_result`**：`adjustCutForToolPairs()` 会检查切分点有没有落在 `tool` 消息上，如果落上了就往前挪到对应的 `assistant(tool_use)` 之前，避免压缩后因孤立 `tool_use_id` 被模型接口直接报 400。
- **确定性状态块防失忆**：不只靠模型自由总结（容易把改过哪些文件、跑过哪些命令全总结没了），`compaction-prompt.ts` 会把**文件操作记录、执行过的命令、关键问答结论**作为确定性状态块保留下来，跨多轮压缩依然不失忆。
- **两阶段渐进式 Skill**：启动时只注入轻量目录索引，真正用到某项技能时再调用 `skill_load` 按需拉取 `SKILL.md` 正文，不平白浪费首轮上下文。

## 为长时间阅读打磨的终端 TUI

两小时的重构会话里，满屏滚原始 Markdown 非常耗眼。`oma` 的 TUI 做了结构化工具调用折叠、运行中随时插话纠偏（steer），还支持**在终端里直接渲染 Mermaid 架构图**：

![oma TUI 在终端里直接渲染 Mermaid 架构图](../screenshots/oma-tui-mermaid.png)

![oma TUI 实时交互编程会话与结构化工具调用面板](../screenshots/oma-tui-real.png)

## 和 `pi`（`pi-coding-agent`）相比怎么样？

Mario Zechner 做的 **`pi`**（`pi-mono` / `pi-coding-agent`）是目前开源社区里设计最干净的 Coding Agent 之一。它的哲学非常鲜明——*“让工具适应你的工作流，而不是反过来”*：默认只带 **4 个核心工具**（`read`、`write`、`edit`、`bash`），系统提示词极短，通过可热重载（`/reload`）的 TypeScript 扩展让极客自己把一切拼出来。

老实说，`oma` 在很多底层审美上和 `pi` 是同路人：清晰分层的 TypeScript、`packages/ai` 统一多协议模型层、透明可审计的 Agent Loop、保留式 TUI，甚至分支会话树的思路都很接近。两者的分水岭在于**各自优化的使用场景不同**：

| 对比维度 | `pi`（`pi-coding-agent`） | `oma`（`@chengchenccc/oh-my-agent`） |
|---|---|---|
| **设计目标** | 面向极客个人的极简可定制画布 | 开箱即用的安全加固运行时：既可单机用，也直接承担 CrewDesk 的无人值守 ACP Worker |
| **默认工具集** | 极致精简：**4 个工具**（`read/write/edit/bash`），其余靠扩展拼装 | 开箱配齐：`read/write/edit/bash` + `grep` / `glob` / `ls-tree` / `read-image` / 沙箱 `eval` / `web` / `browser` / `ask-question` / `todo` / `skill_load` 与原生 MCP 挂载 |
| **安全与权限** | 默认克制，信任开发者本机终端（需要护栏靠扩展自加） | 内置 Fail-Closed 审批流、反注入 LLM 权限分类器（`auto` 模式）、Linux `bwrap` / macOS Seatbelt OS 沙箱 + `.mcp.json`/`.oma/` 只读防篡改 |
| **上下文与压缩** | 极短基础提示词 + 会话树压缩 | 读侧旧工具结果裁剪（保护窗口 + 受保护工具）+ 配对安全的结构化压缩（保留文件操作/命令/问答状态块） |
| **扩展方式** | 会话内自修改 TypeScript 扩展 + `/reload` 热加载 + Pi 包生态 | 普通对象生命周期插件（`beforeTool`/`afterTool`/`beforeStop`/`transformToolArgs`）、两阶段 `SKILL.md` 与一等 MCP 支持 |
| **运行环境** | Node.js / npm 生态 | 原生 Bun（启动快、原生 `Bun.spawn` 与 SQLite）+ 终端原生 Mermaid 渲染 |

**到底该选哪个？**

- 如果你追求最轻的 4 工具个人画布，喜欢边用边让 Agent 给你写热重载 TS 扩展，**`pi`** 非常顺手。
- 如果你想要 Bun 的启动速度，并且希望**开箱就有 OS 沙箱、Fail-Closed 审批、防注入自动权限分类、两级压缩和原生 MCP**（不用自己到处拼扩展），或者后续想无缝升级到多 Agent 控制台，**`oma`** 更省心。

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

等单终端不够用、想让前台 Super Agent 帮你协调隔离 Worker 和二号成员验收时，直接执行 `oma gateway up`，就能在同一套运行时上拉起完整的 [CrewDesk](../super-agent-attention-firewall/)。
