---
title: 事项追踪、二号成员交付门与 Git Wiki
description: 用 Requirements 跨会话沉淀工程目标与验收标准，用二号成员交付门防止单点自证，并在 Git 驱动的共享 Wiki 中复利沉淀团队知识。
---

# 事项追踪、二号成员交付门与 Git Wiki

> **语言：** [English](./requirements-and-wiki.md) · **简体中文**

聊天记录会很快沉底，但工程目标、核验依据和长期架构经验不应随对话流失。CrewDesk 将 **事项（Requirements）**、**二号成员交付门** 与 **Git 驱动的共享 Wiki** 直接嵌进研发主流程。

## 事项追踪（`/requirements`）

进入 **Work → Requirements** 查看跨会话沉淀的全部进行中与已完成目标。

![事项追踪](../screenshots/requirements.png)

### 一条事项记录什么

每条 Requirement 持久化保存结构化工程事实：

- **目标与约束（Goal & Constraints）**：要解决什么问题、不能突破哪些边界。
- **验收标准（Acceptance Criteria）**：交付前必须满足的具体检查项。
- **预期交付物（Expected Deliverables）**：代码分支、调查报告或带类型的 `artifacts://`。
- **完整关联图谱**：自动挂载该事项下的全部会话、Agent Run、独立工作区与产物。

### 在对话中管理事项（`/requirement_memory`）

- 当你向 PA 下达真实多步目标时，PA 会自动调用 `requirement_track` 建项或更新进度。
- 对话正文中引用 `/requirements/<id>` 时自动渲染为**行内事项胶囊**（带实时标题与状态），点击直接在右侧 Inspector 抽屉查看目标与验收清单，不打断对话流。
- 隔了几周想重启某条线，只需对 PA 说「把产物清理那个需求捡起来」，PA 通过 `requirement_query` 即可连同历史产物与约束原样接续。

## 二号成员交付门（Two-Agent Delivery Gate）

让写代码的同一个 Agent 给自己批卷子极易漏掉边界问题。CrewDesk 在后端强制执行 **二号成员交付门**：

1. **开发成员推至隔离分支**：Coder 只允许把代码推到 `agent/<runId>` 分支，并附上测试证据与 `artifacts://` 产物。
2. **后端自动核验盖章**：若在开发成员最后一次改文件之后，**没有任何第二位独立成员**（如 Reviewer）完成只读核验，后端会自动在交付消息末尾盖上 **「⚑ 核验：本轮交付未经核验」**——纯确定性判定，模型无法用话术绕过。
3. **解除交付门**：PA 派发独立评审 Worker 复核 diff 与测试通过后，交付状态转为 **已核验**，最终由你决定是否合并代码。

## Git 驱动的共享 Wiki（`/wiki`）

进入 **Capabilities → Wiki** 浏览团队沉淀的长期知识库。

![Git Wiki](../screenshots/wiki.png)

### 为什么用 Git Wiki 而不是黑盒聊天记忆？

- **人机共读、可版本回溯**：每一页都是提交在 Git 中的纯 Markdown 文件，人可以直接编辑、看 diff，Agent 也能精准检索。
- **来源可溯源（`raw/`）**：外部参考资料、深度调查结论与代码引用随主题页一并沉淀，避免“无来源断言”。
- **CAS 并发安全更新**：`/wiki_manage` 走带版本号的 `wiki_patch`，多任务并发更新绝不静默覆盖。
- **自动健康巡检（`wiki_lint`）**：定期检查死链与孤岛页，还可结合 `/reminder_manage` 或定时 Workflow 每周自动巡检。

### 日常沉淀姿势

1. 每逢搞定一次棘手排障或敲定关键架构方案，对 PA 说一句：「用 `/wiki_manage` 把这次幂等键设计和踩坑原因记进 Wiki。」
2. 下次派单给新 Worker 做相关模块时，PA 会先查 `wiki_query` / `wiki_read`，把团队已有经验直接带进任务 Brief。
