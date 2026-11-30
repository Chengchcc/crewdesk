---
title: 事项追踪与二号成员交付门
description: 用 /requirements 跨会话沉淀目标、约束与验收标准，并用后端确定性判定的二号成员交付门防止单点自证。
---

# 事项追踪与二号成员交付门

> **语言：** [English](./requirements.md) · **简体中文**

聊天记录会不断上滑，但工程目标、约束与验收依据必须长期结构化留存。CrewDesk 将 **事项（Requirements）** 与 **二号成员交付门** 直接绑定到每一次代码交付。

![事项追踪](../screenshots/requirements.png)

## 事项追踪（`/requirements`）

进入 **Work → Requirements** 统一查看所有进行中与已完成的工程目标。

### 一条事项包含什么

- **目标与约束（Goal & Constraints）**：要达成什么结果、哪些红线不能碰。
- **验收标准（Acceptance Criteria）**：关闭前必须满足的具体检查项。
- **预期交付物（Expected Deliverables）**：分支、审计报告或带类型的 `artifacts://`。
- **完整关联图谱**：自动关联该事项下的全部会话、Agent Run、事项专属工作区与交付产物。

### 在对话中追踪与召回（`/requirement_memory`）

- 当你下达多步研发目标时，PA 自动调用 `requirement_track` 登记或更新事项。
- 对话中的 `/requirements/<id>` 自动渲染为可点击的 **行内事项胶囊**（带实时标题与推导状态），点击即可在右侧 Inspector 查看全文。
- 隔了几周想重启任务，只需说「把产物清理那个需求捡起来」，PA 通过 `requirement_query` 即可连同历史产物与约束原样接续。

## 二号成员交付门（Two-Agent Delivery Gate）

让改代码的同一个 Agent 自己宣布「已验证」很容易遗漏边界问题。CrewDesk 在后端强制执行确定性的 **二号成员交付门**：

1. **开发成员推至 `agent/<runId>`**：Worker 只能把改动推到隔离分支，并附带测试结果与 `artifacts://` 产物。
2. **后端自动核验盖章**：若在开发成员最后一次改文件之后，**没有任何第二位独立成员**（如 Reviewer）完成只读核验，后端会自动在交付末尾盖上 **「⚑ 核验：本轮交付未经核验」**——纯代码判据，模型无法用话术绕过。
3. **解除交付门**：独立评审员完成 diff 与测试复核后，交付状态转为 **已核验**，最终由你决定合并。
