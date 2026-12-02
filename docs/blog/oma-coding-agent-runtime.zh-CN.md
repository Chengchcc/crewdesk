---
title: 写一个能无人值守跑的 Coding Agent 运行时：安全沙箱、反注入分类、长会话压缩，以及和 pi 的对比
description: 把 Coding Agent 放进无人值守工作区时，最先翻车的通常是权限绕过与长会话压缩 400 报错。结合自研 Bun 运行时 oma 的真实源码，拆解反注入权限分类器、OS 级沙箱防篡改、配对安全压缩实现，并坦诚对比 Mario Zechner 的 pi。
date: 2026-11-29
tags: oma, Coding Agent, 安全沙箱, 上下文压缩, pi, Bun
image: screenshots/oma-tui-mermaid.png
---

# 写一个能无人值守跑的 Coding Agent 运行时：安全沙箱、反注入分类、长会话压缩，以及和 pi 的对比

写一个能在终端里交互改代码的 Agent 不难，几十行 `while` 循环就能跑起来。但只要你想把它放进无人值守的后台工作区连续跑上一两小时，很快会撞上两类躲不开的底层问题：

1. **安全边界靠提示词根本守不住。** 仓库 README 或抓取的网页里藏一段恶意指令，或者一条超长命令把 `rm -rf` 塞在末尾，很容易绕过朴素的正则拦截；即使开了沙箱，命令若能改写工作区里的 `.mcp.json` 或 `.oma/settings.json`，也能从内部削弱策略。
2. **长重构会话会被旧日志撑垮，压缩一不小心就触发 API 400。** 几十次 `grep` 和测试输出很快把 KV Cache 命中率打崩；简单按长度截断历史消息，一旦把 `assistant(tool_use)` 和 `tool(tool_result)` 从中间切开，大模型接口直接报孤立 `tool_use_id` 错误。

这篇笔记记录我在开源 Bun 运行时 **`oma`**（`@chengchenccc/oh-my-agent`，既可单机独立跑，也是 [CrewDesk](https://github.com/Chengchcc/crewdesk) 后台的 ACP 执行引擎）里踩过真坑后写下的几段核心实现，最后也坦诚对比一下我个人很喜欢的 **`pi`**（`pi-coding-agent`）。

## 一、底层契约：把大模型 SDK 挡在核心循环之外

`oma` 核心循环对任何厂商 SDK 零依赖，唯一的对接面只有一行流式接口：

```ts
ChatModel.stream(messages, opts?) -> AsyncIterable<AIMessageChunk>
```

Anthropic、OpenAI 兼容接口、DeepSeek、Groq、OpenRouter 以及 `~/.oma/models.yml` 路由全留在 `packages/ai`。这么切分的最大收益在测试：整套循环、审批、插件、溢出恢复和压缩回归全跑在确定性替身 `echoModel()` 上，不发真实网络请求，毫秒级跑完。

插件系统同样不搞类继承，就是一个普通对象 `{ name, hooks?, tools?, meta? }`，启动前由 `validatePlugins()` 拦截重名和工具冲突。

## 二、安全与权限：反注入分类器 + 防篡改 OS 沙箱

在 `permissionMode: "ask"` 下，敏感动作直接暂停循环并抛出审批请求，超时或通道异常一律 Fail-Closed 拒绝。但真要跑在 `permissionMode: "auto"` 自动模式下，光靠规则黑名单远远不够。

### 1. 反注入 LLM 权限分类器（`permission-classifier.ts`）

凡是会产生外部副作用的工具（`bash`、`eval`、`mcp__*`、插件代码工具），执行前都会经过独立的权限分类器。设计里最关键的不是提示词写得多严，而是**上下文隔离与截断防护**：

- **分类器永远看不到任何工具返回结果。** 它只能看到「用户自己发过的消息」和「即将执行的工具调用」。哪怕仓库文件或网页抓回来的正文里藏了提示词注入，也根本进不了分类器的输入。
- **防止头部填充绕过截断。** 很多实现会对超长参数做 `slice(0, 8000)`，攻击者只要在前面塞满 8,000 字符注释，把破坏性命令藏在末尾就能逃过检查。`oma` 改为保留头 4,000 加尾 4,000 字符，并显式插入 `[TRUNCATED ...]` 标记：

```ts
const serialized = JSON.stringify(input) ?? "undefined";
const MAX_INPUT_CHARS = 8000;
// 不静默丢掉尾部：同时保留头尾并插入显式截断标记，提醒分类器默认拦下超长载荷
const formattedInput =
  serialized.length <= MAX_INPUT_CHARS
    ? serialized
    : `${serialized.slice(0, 4000)}\n... [TRUNCATED ${serialized.length - 8000} chars of ${serialized.length} total] ...\n${serialized.slice(-4000)}`;
```

系统指令同时规定：只要载荷带 `[TRUNCATED ...]`，除非明显是无害只读动作，一律判定 `block` 交回人工审核；模型返回不可解析、超时或流中断，同样 Fail-Closed 判定 `block`。

### 2. OS 级沙箱的两个实战补丁（`bash-sandbox.ts`）

在内核层，`oma` 在 Linux 上用 **Bubblewrap（`bwrap`）**、在 macOS 上用 **Seatbelt（`sandbox-exec`）** 收紧文件写入和网络边界。这里有两个踩过真坑才补上的细节：

- **先遮蔽宿主目录，再把策略文件重挂为只读。** Linux 下 `bwrap` 绑定工作区*之前*，先用 `--tmpfs` 遮蔽 `/root`、`/home` 和 `/tmp`，把宿主的 `~/.ssh`、`~/.oma`、`~/.env` 藏掉；同时把可写工作区里的 `.mcp.json`、`.oma/plugins.json`、`.oma/settings.json` 与 `.oma/settings.local.json` 重新挂载为只读，防止命令顺手改写 MCP 地址或削弱安全策略。
- **隔离 `/dev/tty`。** 后台命令一律以 `detached: true`（`setsid`）加 `stdin: "ignore"` 启动，避免 `ssh`、`scp` 这类程序抢占 TUI 的控制终端、把密码提示刷乱界面或吞掉按键。

## 三、长会话上下文治理：读侧裁剪 + 配对安全压缩

面对两小时的重构会话，`oma` 把上下文治理拆成两级，尽量推迟触发昂贵的全量摘要：

1. **第一级：读侧旧工具结果裁剪（`tool-pruning.ts`）。** 构造发往模型的消息投影时，从最新消息往回保护最近 **8,000 Token** 的工具输出不动，且跳过受保护工具（已加载的 `SKILL.md`、计划文件、配置快照）；更早的大块输出和图片换成简短 `[pruned: ...]` 占位，既保住配对关系，也不改底层持久化会话记录。
2. **第二级：配对安全的结构化压缩（`compaction.ts`）。** 真正逼近窗口上限时，除了在压缩提示词里用确定性状态块保留「改过哪些文件、跑过哪些命令、关键问答结论」，切分点还必须经过 `adjustCutForToolPairs()` 校验：

```ts
function adjustCutForToolPairs(messages: readonly CodingSessionEntry[], cutIdx: number): number {
  let cut = cutIdx;
  while (cut > 0 && cut < messages.length && messages[cut]?.type === "message") {
    const first = messages[cut] as { role?: string; message?: { blocks?: Array<{ type?: string; tool_use_id?: string }> } };
    if (first.role !== "tool") break;
    const toolUseIds = new Set(
      (first.message?.blocks ?? [])
        .filter((b) => b.type === "tool_result" && typeof b.tool_use_id === "string")
        .map((b) => b.tool_use_id!),
    );
    if (toolUseIds.size === 0) break;
    let earliestIdx = -1;
    for (let i = 0; i < cut; i++) {
      const m = messages[i] as { role?: string; message?: { blocks?: Array<{ type?: string; id?: string }> } };
      if (m.role === "assistant" && m.message?.blocks?.some((b) => b.type === "tool_use" && b.id && toolUseIds.has(b.id))) {
        earliestIdx = i;
        break;
      }
    }
    if (earliestIdx === -1) break;
    cut = earliestIdx;
  }
  return cut;
}
```

只要切分点落在 `tool` 消息上，函数就会往前退到对应的 `assistant(tool_use)` 之前，避免压缩后因孤立 `tool_use_id` 直接报 400。

终端交互上，`oma` 的 TUI 做了结构化工具折叠、运行中随时插话纠偏（steer），也支持在终端里直接渲染 Mermaid 图：

![oma TUI 在终端里直接渲染 Mermaid 架构图](../screenshots/oma-tui-mermaid.png)

![oma TUI 实时交互编程会话与结构化工具调用面板](../screenshots/oma-tui-real.png)

## 四、和 `pi`（`pi-coding-agent`）的坦诚对比

Mario Zechner 做的 **`pi`**（`pi-mono` / `pi-coding-agent`）是目前开源社区里设计非常干净的 Coding Agent 之一。它的立场鲜明：默认只带 **4 个核心工具**（`read`、`write`、`edit`、`bash`），系统提示词极短，靠支持热重载（`/reload`）的 TypeScript 扩展让开发者自己拼出工作流。

`oma` 在底层审美上和 `pi` 很近（清晰分层的 TypeScript、统一多协议模型层、透明可审计的循环与分支会话树），但两者面向的使用场景不同：

| 对比维度 | `pi`（`pi-coding-agent`） | `oma`（`@chengchenccc/oh-my-agent`） |
|---|---|---|
| 设计重心 | 面向极客个人的极简可定制底座 | 开箱即用的安全加固运行时，兼顾单机终端与无人值守 ACP Worker |
| 默认工具集 | 4 个工具（`read/write/edit/bash`），其余靠扩展拼装 | 开箱配齐文件、检索、沙箱 `eval`、`web`、`browser`、`todo`、两阶段 `skill_load` 与原生 MCP |
| 安全与权限 | 默认信任本机终端，护栏按需靠扩展加 | 内置 Fail-Closed 审批、反注入权限分类器、Linux `bwrap` / macOS Seatbelt 沙箱与策略只读防篡改 |
| 上下文压缩 | 极短基础提示词 + 会话树压缩 | 读侧 8k Token 保护窗口裁剪 + 配对安全压缩 + 文件/命令状态块 |
| 扩展与生态 | 会话内自改 TS 扩展 + `/reload` 热加载 + Pi 包生态 | 普通对象生命周期插件、两阶段 `SKILL.md` 与原生 MCP |
| 运行环境 | Node.js / npm 生态 | 原生 Bun（启动快、原生 `Bun.spawn` 与 SQLite）+ 终端 Mermaid 渲染 |

**怎么选，以及 `oma` 的真实短板：**
- 喜欢最轻的 4 工具底座、习惯边用边让 Agent 写热重载 TS 扩展，**`pi`** 非常顺手，社区扩展生态也更成熟；
- 需要 Bun 启动速度、希望开箱就有 OS 沙箱、反注入自动权限分类、两级压缩与原生 MCP（不想自己拼护栏），或者后面要接多 Agent 后台运行，**`oma`** 更省心；
- `oma` 的代价也很直接：强绑 Bun 运行时、默认工具集更重，而且像 OS 沙箱（Linux `bwrap`）在部分受限容器环境里需要宿主内核开启 user namespaces 才能生效。

## 五、30 秒单独试用 `oma`

不用部署任何后端，装完就能在自己项目里跑：

```bash
bun add -g @chengchenccc/oh-my-agent@rc

export ANTHROPIC_API_KEY=sk-ant-...
oma
```

支持 OpenAI、DeepSeek、Groq、OpenRouter 或自定义兼容网关（详见[模型与 Provider 配置文档](../../docs/zh/providers/)）。等单终端不够用时，直接敲 `oma gateway up` 就能在同一套运行时上拉起完整的 [CrewDesk](../super-agent-attention-firewall/)。

---

**源码参考：**
- 权限分类与截断防护：[permission-classifier.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/oh-my-agent/src/core/runtime/permission-classifier.ts)
- 配对安全压缩与读侧裁剪：[compaction.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/oh-my-agent/src/core/runtime/compaction.ts) · [tool-pruning.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/oh-my-agent/src/core/runtime/tool-pruning.ts)
