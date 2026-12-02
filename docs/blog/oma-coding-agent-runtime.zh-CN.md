---
title: 拆解 oma：用 Bun 从零写一个独立的 Coding Agent 运行时与 TUI
description: 不想先装一整套控制台也没关系——你可以 30 秒直接上手 CrewDesk 背后的主力引擎 oma。聊聊它的单契约模型层、纯对象插件、Fail-Closed 审批和终端 Mermaid 渲染。
date: 2026-12-01
tags: oma, Coding Agent, Bun, TUI, 开源
image: screenshots/oma-tui-mermaid.png
---

# 拆解 oma：用 Bun 从零写一个独立的 Coding Agent 运行时与 TUI

前面聊了 [CrewDesk](https://github.com/Chengchcc/crewdesk) 的多 Agent 控制台，但真正每天在后台读代码、跑测试、改文件的核心执行引擎，其实是一个可以完全独立使用的开源命令行工具：**`oma`**（npm 包名 `@chengchenccc/oh-my-agent`）。

如果你暂时不想部署整套 Web 后台和飞书机器人，完全可以直接把 `oma` 当成一个本地终端里的 Coding Agent 来用——不需要数据库，不需要起服务，直接连你的大模型 API 和本地仓库就能干活。等哪天需要多 Agent 团队协作时，它又能无缝作为 CrewDesk 背后的主力 ACP Worker 运行。

## 为什么自己从零写一套运行时？

做 CrewDesk 时，我需要一个边界足够清晰、每一条生命周期规则都能单测覆盖的执行内核——权限审批怎么超时拒绝、上下文快满时怎么裁剪旧工具输出、插件怎么拦截工具参数，都不能藏在黑盒里。

整个 `oma` 运行时围绕四个克制的设计决策展开：

### 1. 核心循环只认一个极窄的 `ChatModel` 契约

`apps/oh-my-agent/src/core` 里的 Agent Loop 对具体大模型 SDK 零依赖，唯一的对接面是 `packages/message` 里的流式接口：

```ts
ChatModel.stream(messages, opts?) -> AsyncIterable<AIMessageChunk>
```

Anthropic、OpenAI 兼容接口、DeepSeek、Groq、OpenRouter 以及自定义的 `~/.oma/models.yml` 全放在外层的 `packages/ai`。这样做最直接的好处体现在测试上：整套循环、插件、审批和上下文压缩的回归测试，全靠确定性的 `echoModel()` 脚本替身跑完，不发一条真实 API 请求，毫秒级出结果。

### 2. 插件只是普通对象，不搞复杂的继承体系

在 `oma` 里写一个插件不需要继承基类，只需要导出一个普通对象 `{ name, hooks?, tools?, meta? }`，按需挂钩子：

- `beforeRun` / `afterRun`：单次运行的初始化与收尾
- `beforeModel` / `afterModel`：发给模型前的消息投影与观测
- `transformToolArgs` / `beforeTool` / `afterTool`：参数改写、安全策略拦截、结果裁剪
- `beforeStop` / `afterStop`：在 Agent 提前收工前做拦截校验（比如清单还没勾完就继续跑）

启动前会先跑 `validatePlugins()`，插件重名或工具名冲突直接报错，绝不在跑了一半时才炸。

### 3. Fail-Closed 审批、渐进式 Skill 与上下文压缩

一个能真正干活的 Coding Agent，最怕两件事：失控乱跑命令，以及长会话把上下文撑爆。

- **Fail-Closed 审批流**：标记为 `ask` 的敏感工具会暂停循环，发出 `approval_request` 等人确认；一旦超时，一律按拒绝处理。
- **两阶段渐进式 Skill 加载**：不把十几份长技能文档硬塞进系统提示词，而是先给模型一份极轻的目录索引，用到哪份再用 `skill_load` 按需拉正文。
- **自动裁剪与压缩**：长任务中自动裁剪过大的历史工具输出，并在接近上下文上限前做摘要压缩，跑几个小时的重构也不会突然崩掉。
- **原生工具 + MCP 挂载**：内置 `read` / `write` / `edit` / `bash` / `grep` / `glob` / `eval`，同时可以直接挂载外部 MCP Server。

### 4. 为长时间阅读打磨的终端 TUI

很多 CLI Agent 的输出是一大坨滚动的原始 Markdown，看十分钟眼睛就花了。在 `oma` 的 TUI 里，我们花了不少功夫整理视觉层级：结构化工具调用折叠区、运行中随时插话纠偏（steer），以及**在终端里直接渲染 Mermaid 架构图**。

![oma TUI 在终端里直接渲染 Mermaid 架构图](../screenshots/oma-tui-mermaid.png)

![oma TUI 实时交互编程会话与结构化工具调用面板](../screenshots/oma-tui-real.png)

## 30 秒单独上手 `oma`

只要本机装了 Bun，不需要启动 CrewDesk 网关，两条命令就能直接试：

```bash
bun add -g @chengchenccc/oh-my-agent@rc

# 在当前代码仓库里打开交互式 TUI
export ANTHROPIC_API_KEY=sk-ant-...
oma

# 或者命令行单次执行
oma -p "用 5 条要点总结当前仓库的架构"
```

*(如果用 OpenAI、DeepSeek、Groq、OpenRouter 或自建中转，配对应环境变量或在 `~/.oma/models.yml` 里声明即可，详见[模型与 Provider 配置文档](../../docs/zh/providers/)。)*

等单终端不够用、想让前台 Super Agent 帮你协调多分支隔离开发和二号成员验收时，直接执行 `oma gateway up`，就能在同一套运行时上拉起完整的 CrewDesk 控制台。
