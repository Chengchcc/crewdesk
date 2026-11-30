---
title: 斜杠命令与技能
description: 内置会话斜杠命令（/clear、/compact、/stop、/title、/export、/help）、全部 11 个按角色分流的斜杠技能与 PA 诊断/评测工具完整参考。
---

# 斜杠命令与技能

> **语言：** [English](./slash-commands.md) · **简体中文**

在输入框开头输入 `/` 或点击 **/ Commands** 即可唤起命令面板。CrewDesk 将**客户端即时会话命令**与基于 Product MCP 的 **11 个按角色分流渐进式技能**统一收口在同一入口。

## 内置会话命令

这些命令直接作用于当前会话（除 `/compact` 外不额外消耗模型推理轮次）：

| 命令 | 参数 | 说明 |
|---|---|---|
| `/clear` | 无 | 清空当前 Agent 的工作记忆，同时保留界面可见的历史对话记录。 |
| `/compact` | 无 | 将较早轮次压缩为摘要，释放长会话的上下文窗口。 |
| `/stop` | 无 | 中止正在运行中的 Agent 轮次（空闲时仅弹出本地提示，不发多余请求）。 |
| `/title <标题>` | 必填 | 立即更新当前会话标题并同步刷新左侧会话列表。 |
| `/export` | 无 | 将完整会话导出为可下载的 `.md` Markdown 文件。 |
| `/help` | 无 | 弹出所有内置会话命令的速查提示。 |

## 按角色分流的斜杠技能（11 个内置技能）

内置技能位于仓库 `skills/` 目录，通过 `SKILL.md` frontmatter 中的 `roles: front`（PA）或 `roles: worker` 声明可见范围。命令面板只展示当前会话角色被授权调用的技能。

### PA 控制面技能（`roles: front`）

| 斜杠技能 | 调用的 Product MCP 工具 | 典型场景 |
|---|---|---|
| `/member_manage` | `team_list`、`agent_read`、`agent_write`、`agent_create`、`model_list` | 查看花名册，提议新增或修改成员的引擎、模型、角色与写路径权限。 |
| `/project_manage` | `project_list`、`project_detail`、`project_propose`、`project_attach` | 注册或编辑 Git 项目，提议将仓库绑定到对应 Worker。 |
| `/requirement_memory` | `requirement_track`、`requirement_query` | 跨会话创建、更新与召回已追踪的事项（Requirement）。 |
| `/team_dispatch` | `dispatch`、`steer_worker`、`cancel_worker`、`answer_worker_request`、`ask_question`、`resource_read`、`artifact_*`、`history_*` | 拆解多步任务、派单或中途纠偏 Worker、凭 Wiki 回复阻塞并读取 7 类领域资源 URI。 |
| `/wiki_manage` | `wiki_query`、`wiki_read`、`wiki_create`、`wiki_patch`、`wiki_lint`、`wiki_source_add` | 检索、按来源引用沉淀、带 CAS 版本号安全更新并巡检共享 Git Wiki。 |
| `/reminder_manage` | `remind_me`、`reminder_list`、`reminder_cancel` | 在会话内安排、查询或取消一次性提醒与 UTC cron 周期巡检。 |
| `/workflow_design` | `workflow_read`、`workflow_save`、`workflow_run` | 起草并强校验 `*.workflow.json` 节点图，以提案送入可视化编辑器（PA 与 Worker 均可用）。 |
| `/skills_about` | `skill_load`、`${SKILL_DIR}` 渐进式索引 | 查看两阶段渐进式技能发现机制与配套脚本加载规则（PA 与 Worker 均可用）。 |

> **AI-Native 诊断与评测工具**：除斜杠技能外，PA 还可按需直接调用 `run_diagnose`、`eval_list`、`eval_inspect`、`eval_run`、`eval_diff`、`eval_case_add` 与 `eval_auto_tune`，用自然语言驱动异常排障、回归评测与 Auto-Tune 调优（详见 [可观测性、回归评测与 Auto-Tune](./observability.zh-CN.md)）。

### Worker 执行面技能（`roles: worker`）

| 斜杠技能 | 工具与能力 | 典型场景 |
|---|---|---|
| `/worker_delivery` | `report`、`handback`、`project_push`、`artifact_upload`、`todo_write` | 附带核验依据汇报进展、退回越界任务、安全推送 `agent/<runId>` 并上传产物。 |
| `/agent_doctor` | 工作区记忆 + 权威账本比对 | 对“跑偏/失忆”的队友做体检并给出定向修复建议，不擅自改动对方文件。 |
| `/agent_fanout` | `task`（最多 64 项 / 8 并发）、`workflow_run` | 发起批量子 Agent 并行审计、迁移、多源调研或沙箱编排脚本。 |

关于两阶段渐进式加载原理与自定义技能包安装，详见 [技能包与 `SOUL.md`](./skills.zh-CN.md)。
