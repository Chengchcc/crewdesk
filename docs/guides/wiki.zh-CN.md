---
title: Git 共享 Wiki
description: 在 /wiki 中维护落在 Git 里的团队长期知识库：纯 Markdown 主题页、raw/ 来源引用、CAS 并发安全更新与自动 wiki_lint 巡检。
---

# Git 共享 Wiki

> **语言：** [English](./wiki.md) · **简体中文**

CrewDesk 用产品级的 **Git 驱动共享 Wiki**（`/wiki`）沉淀长期工程经验，而不是把关键结论埋进聊天历史或黑盒向量库。

![Git Wiki](../screenshots/wiki.png)

## 核心特性

- **Git 中的纯 Markdown**：每一页都是普通 `.md` 文件并提交进 Git，人与 Agent 均可直接阅读、看 diff 和修改。
- **可溯源引用（`raw/`）**：外部参考材料、排查记录与调查产物存放在 `raw/` 目录，与编译后的主题页相互引用，杜绝“无依据断言”。
- **CAS 并发安全更新**：`wiki_patch` 写入前校验版本号，多任务并行更新绝不静默覆盖。
- **自动健康巡检（`wiki_lint`）**：定期扫描死链、过期内容与结构异常。

## 用 `/wiki_manage` 操作 Wiki

在对话中调用 `/wiki_manage`，PA 会使用以下 6 个 Product MCP 工具：

| 工具 | 作用 |
|---|---|
| `wiki_query` | 派单前按主题检索已有知识页。 |
| `wiki_read` | 按路径读取完整 Wiki 页面。 |
| `wiki_source_add` | 将原始参考资料或引用材料收录进 `raw/`。 |
| `wiki_create` | 基于原始引用新建主题页。 |
| `wiki_patch` | 带 CAS 版本校验安全更新已有页面。 |
| `wiki_lint` | 全库运行健康巡检。 |

## 推荐的团队复用习惯

1. **派单前先查 Wiki**：PA 调用 `wiki_query`，把仓库踩坑记录与约定直接带进 Worker Brief。
2. **排查完立刻入库**：对 PA 说「用 `/wiki_manage` 把这次根因和修复范式连同调查产物引用记进 Wiki」。
3. **每周自动巡检**：结合定时 [Workflow](./workflows.zh-CN.md) 或 `/reminder_manage` 每周跑一次 `wiki_lint`。
