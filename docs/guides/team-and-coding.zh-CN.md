---
title: 团队成员、项目仓库、技能与 Coding 终端
description: 配置多引擎 AI 工程团队（oma / Claude Code / pi / omp）、管理 Skills 与外部 MCP、安全绑定 Git 项目并使用浏览器内 worktree 终端。
---

# 团队成员、项目仓库、技能与 Coding 终端

> **语言：** [English](./team-and-coding.md) · **简体中文**

CrewDesk 允许你按岗位组建一支专职 AI 工程团队：每个成员拥有独立的引擎、模型、人设、技能包、MCP 服务与路径权限护栏，同时共享同一个控制台与对话账本。

## 管理团队与四引擎混用（`/team`）

进入 **Team & Projects → Members** 查看、创建或编辑团队成员。

![多引擎团队](../screenshots/team.png)

### 一条 ACP 轨接入四个 Coding 引擎

按角色自由挑选最合适的底层引擎，切换引擎完全不影响 Web 控制台、飞书机器人与审批流：

| 引擎 | 适用场景 | 说明 |
|---|---|---|
| **`oma`** | PA 与通用 Worker 的内置默认运行时 | 随 CrewDesk 内置发布，原生支持 todo、渐进式技能、上下文压缩与独立 TUI。 |
| **Claude Code** | 复杂仓库重构与重度编码任务 | 经统一 ACP 子进程边界驱动，保留原生 session 续接。 |
| **`pi`** | 独立代码评审与差异化模型栈 | 非常适合作为「二号成员交付门」的独立评审员。 |
| **`omp`** | 深度调研与多厂商模型目录 | 共享同一 ACP 协议轨与审批机制。 |

### 角色分工与工作区即配置

- **前台助理（`front` / PA）**：管理你的注意力、梳理事项、派发 Worker 并调用 Product MCP 控制面技能；物理上剥离了所有 shell 与文件读写工具。
- **专职执行者（`worker`）**：在独立子会话与隔离 Git 副本里干活。
- **纯文件配置**：成员人设（`SOUL.md`、`USER.md`）、记忆、技能与配置都以普通文件存在工作区里，每次 Run 启动时冻结快照。

### 成员级安全护栏

每个 Worker 可独立配置执行围栏：

- **权限模式**：`ask`（需人工审批）、`auto`（策略内自动放行）或 `deny`。
- **路径围栏**：`allow_write_paths` 与 `deny_write_paths` 精确限定允许或禁止写入的目录。
- **命令围栏**：`deny_commands` 在执行前拦截高危 shell 命令。

## 提议 ≠ 保存（用对话改配置）

成员、项目、工作流编辑页均内置侧边 **PA 对话面板**，可直接用斜杠技能提出改动：

- `/member_manage`：「新增一个跑在 `pi` 上的安全评审员，只读访问后端仓，重点查鉴权与 SQL 注入。」
- `/project_manage`：「把 `/srv/repos/payments-api` 注册成项目并授权给后端开发 Worker。」

PA 绝不会偷偷覆盖线上配置，而是返回逐字段对比的 **Proposal 卡片**：

1. 点击 **填入表单（Adopt to form）** 预填字段；
2. 人工检查每一项改动并按需微调；
3. 显式点击 **保存（Save）** 才落盘生效。

## 技能包与外部 MCP 服务

### 技能包管理（`/team/skills`）

- **按角色分流的内置技能**：`skills/` 下的每个 `SKILL.md` 在 frontmatter 声明 `roles: front` 或 `roles: worker`，PA 与 Worker 各自只加载有权执行的技能。
- **两段式渐进加载**：平时只向模型暴露轻量的技能目录，调用 `skill_load` 时才按需加载正文与 `${SKILL_DIR}` 附带脚本，节省上下文 Token。
- **自定义技能包**：支持从 Git 仓库或 ZIP 包导入自定义技能并按成员挂载。

### 外部 MCP 服务（`/team/mcp`）

- 在 `/team/mcp` 统一登记外部 MCP Server（数据库、工单系统、内部文档工具等），再在成员编辑页按需勾选开关。
- 所有 MCP 鉴权 Header 与密钥仅存于后端，HTTP 读取接口一律脱敏掩码。

## Git 项目绑定与隔离工作区（`/team/projects`）

在 **Team & Projects → Projects** 中登记本地或远端 Git 仓库并授权给指定 Worker：

1. PA 派发带事项与项目上下文的任务时，后端为该事项分配**独立 Git 副本 / worktree**，多位 Worker 并行开发互不踩踏工作树。
2. Worker 完工后调用 `project_push` 时，后端在代码层强制仅允许推向 `agent/<runId>` 分支（直推 `main` / `master` 会直接被拒绝）。
3. 经评审核验通过后，由你决定最终合并。

## 浏览器内 Coding 终端（`/coding`）

进入 **Work → Coding** 可直接从浏览器接入任意活跃工作区的交互式 PTY 终端（`/ws/coding/:id`）：

- 直接在 Worker 正在修改的同一个 worktree 里看 `git diff`、手动跑单测或接管调试，无需翻找临时目录。

## 进阶 Worker 技能：体检与并行扇出

- **`/agent_doctor`**：当某个队友出现“失忆/跑偏”时，派另一位 Worker 对照规范账本事实检查它的工作区记忆，定位漂移点并给出定向修复建议（不擅自修改对方记忆）。
- **`/agent_fanout`**：调用 `task` 发起批量子 Agent 并行扇出（单批最多 64 项 / 8 并发）或用 `workflow_run` 在沙箱中执行修到通过的多阶段脚本，适合全仓审计、批量迁移与多源调研。
