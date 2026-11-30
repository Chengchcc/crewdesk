---
title: PA + Worker 协作模型
description: CrewDesk 如何在代码层硬隔离前台超级助理与专职 Worker 车间、执行「提议 ≠ 保存」，以及 /agent_doctor 与 /agent_fanout 进阶协作。
---

# PA + Worker 协作模型

> **语言：** [English](./team-model.md) · **简体中文**

大多数 Coding Agent 把聊天、规划、跑命令和改代码塞进同一个全能循环——一次理解偏差就可能改坏仓库。**CrewDesk** 在工具层与运行时（而非仅靠提示词）强制划清三类角色边界。

![多引擎团队](../screenshots/team.png)

## 角色分工与代码级硬边界

| 角色 | 负责什么 | 硬边界（代码级强制） |
|---|---|---|
| **你（操作员）** | 团队成员与权限、批准不可逆风险动作、最终合并与验收。 | Agent 可以提议新增配置、项目或工作流，但「采纳建议」≠「保存」，所有变更必须由你确认保存。 |
| **超级助理 PA（前台）** | 守护你的注意力与主会话：澄清意图、建事项（Requirement）、按能力派单、凭 Wiki 回复 Worker 提问并沉淀知识。 | **物理上无任何执行工具**（无 `bash`/`read`/`write`/`edit`/`eval`/浏览器），不能擅自偷改代码仓——任何仓库任务必须派单。 |
| **专职 Worker**（开发 / 评审 / 调研…） | 在独立子会话与隔离 Git 副本里深度执行，可按成员混用 `oma` / Claude Code / `pi` / `omp`。 | 不主动越级打扰人；`project_push` 只允许推到 `agent/<runId>`（禁止直推 `main`/`master`）；`deny_write_paths` 与 `deny_commands` 阻止写逃逸。 |

## 一条需求的端到端闭环

1. **澄清并建项**：你在 Web 或飞书提出目标，PA 将真实多步任务沉淀为 [事项（Requirements）](./requirements.zh-CN.md)。
2. **隔离派单**：PA 调用 `/team_dispatch`（`dispatch`）为对应 Worker 开出独立子会话与隔离 Git worktree。
3. **中途纠偏与分级升级**：PA 可随时 `steer_worker` / `cancel_worker`。Worker 遇阻提问时先由 PA 依据 Brief/Wiki 回复（`answer_worker_request`），必要时升级为持久化的 [Ask 问答卡片](./approvals.zh-CN.md) 交给你拍板。
4. **独立核验**：未经第二位独立成员复核前，交付自动标注 **「未经核验」**（详见 [二号成员交付门](./requirements.zh-CN.md)）。
5. **知识入库**：关键结论与根因分析按来源引用写入 [Git Wiki](./wiki.zh-CN.md)。

## 提议 ≠ 保存（用对话操控控制台）

成员、项目与工作流编辑页均自带侧边 PA 会话面板。调用 `/member_manage`、`/project_manage` 或 `/workflow_design` 绝不会偷偷覆盖已保存配置，而是返回逐字段对比的 **Proposal 卡片**：

1. 点击 **填入表单（Adopt to form）** 预填字段；
2. 人工审阅每一项差异并按需修改；
3. 显式点击 **保存（Save）** 才落盘。

## 进阶团队技能

- **`/agent_doctor`**：给“失忆/跑偏”的队友做体检——对照规范账本事实检查其工作区记忆漂移并给出定向修复建议，不擅自篡改对方文件。
- **`/agent_fanout`**：调用 `task` 发起批量子 Agent 并行扇出（单批最多 64 项 / 8 并发）或在沙箱 VM 执行 `workflow_run` 编排脚本，适合全仓审计、迁移与多源调研。
