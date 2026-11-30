---
title: 斜杠命令与技能速查
description: 完整速查表：6 个内置会话斜杠命令（/clear、/compact、/stop、/title、/export、/help）与 10 个按角色分流的内置 Skill。
---

# 斜杠命令与技能速查

> **语言：** [English](./slash-commands.md) · **简体中文**

在输入框开头输入 `/` 或点击底部 **/ Commands** 即可打开命令面板，包含 **内置会话命令** 与 **按角色分流的渐进式技能（Skills）** 两类。

## 内置会话命令

内置命令由控制台直接执行（除压缩外不消耗常规对话轮次）：

| 命令 | 参数 | 作用 |
|---|---|---|
| `/clear` | 无 | 清空 Agent 工作记忆，但保留界面可见的聊天历史。 |
| `/compact` | 无 | 汇总压缩较早的历史消息，释放长会话上下文窗口。 |
| `/stop` | 无 | 中止当前运行中的 Agent（空闲状态下本地提示，不发无效请求）。 |
| `/title <新标题>` | 必填 | 立即修改当前会话在顶栏与左侧列表中的标题。 |
| `/export` | 无 | 将当前完整对话导出为 `.md` 文件下载到本地。 |
| `/help` | 无 | 弹出全部内置命令速查提示。 |

## 按角色分流的内置斜杠技能

内置技能位于 `skills/`，在 `SKILL.md` frontmatter 中声明 `roles: front`（PA）或 `roles: worker`。面板只会列出当前会话角色有权调用的技能。

### PA 控制面技能（`roles: front`）

| 斜杠技能 | 背后调用的 Product MCP 工具 | 典型用法 |
|---|---|---|
| `/member_manage` | `team_list`、`agent_read`、`agent_write`、`agent_create` | 查看团队花名册，提议新增成员或修改引擎、模型、角色与写路径权限。 |
| `/project_manage` | `project_list`、`project_detail`、`project_propose`、`project_attach` | 注册或编辑 Git 项目，经人工确认给 Worker 绑定或解绑仓库。 |
| `/requirement_memory` | `requirement_track`、`requirement_query` | 跨会话创建、更新与召回事项（Requirement）。 |
| `/team_dispatch` | `dispatch`、`steer_worker`、`cancel_worker`、`answer_worker_request`、`ask_question`、`todo_write`、`artifact_*`、`history_*` | 拆解多步计划、派发或中途纠偏/中止 Worker、凭证据回复阻塞并查看产物。 |
| `/wiki_manage` | `wiki_query`、`wiki_read`、`wiki_create`、`wiki_patch`、`wiki_lint`、`wiki_source_add` | 检索、沉淀来源引用、带 CAS 版本号更新并巡检共享 Git Wiki。 |
| `/reminder_manage` | `remind_me`、`reminder_list`、`reminder_cancel` | 在当前会话内创建、查看或取消一次性与 UTC cron 周期提醒。 |
| `/workflow_design` | `workflow_read`、`workflow_write` | 生成并强校验 `*.workflow.json` 节点图并送进可视化编辑器（PA 与 Worker 均可用）。 |

### Worker 执行面技能（`roles: worker`）

| 斜杠技能 | 能力与工具 | 典型用法 |
|---|---|---|
| `/worker_delivery` | `report`、`handback`、`project_push`、`artifact_upload`、`todo_write` | 按核验标准汇报进展、退回越界任务、安全推回 `agent/<runId>` 与产物。 |
| `/agent_doctor` | 工作区记忆 + 账本对照检查 | 给“失忆/跑偏”的队友做体检并提出定向修复建议（不擅改对方记忆）。 |
| `/agent_fanout` | `task`（最多 64 项 / 8 并发）、`workflow_run` | 发起批量子 Agent 并行审计/迁移/调研，或在沙箱 VM 跑修到通过的编排脚本。 |

了解渐进加载机制与安装自定义技能包，见 [技能包与 `SOUL.md`](./skills.zh-CN.md)。
