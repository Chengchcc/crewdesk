---
title: 用 CrewDesk 写长篇小说实战：Git Wiki 设定集、二号审校门与可控返工工作流
description: 单对话让 AI 写长篇到第 5 章就容易设定崩坏。本文分享一套可直接照搬的 CrewDesk 写作方案：Git Wiki 设定集、总编 PA + 主笔 + 审校分工、带返工预算的章节工作流 DAG，以及 Rewind/Replay 剧情分叉对比。
date: 2026-11-30
tags: 实战案例, 小说创作, Workflow DAG, Git Wiki, CrewDesk
image: screenshots/novel-studio-pipeline-zh.svg
---

# 用 CrewDesk 写长篇小说实战：Git Wiki 设定集、二号审校门与可控返工工作流

[CrewDesk](https://github.com/Chengchcc/crewdesk) 最初是给研发团队做的，后来我发现，写长篇小说同样很能检验多 Agent 系统的成色。

十万字以上的小说，在单对话 Agent 面前暴露的问题，和大型代码库几乎一样：

1. **过了第五章就开始吃书。** 早期章节滚出上下文窗口后，第三章刚摔断左手腕的主角，第九章突然双手挥刀；原本要走三天的雪山路，写着写着变成一下午就到了。
2. **自己写完自己审，查不出毛病。** 让刚写完一章的同一个模型检查逻辑漏洞和 AI 套话，它多半会顺着刚才的思路点头通过。
3. **随手改坏好稿子，或者改稿兜圈子。** 让一个全能对话直接改正文，常把本来写得不错的段落改平；让它「改到满意为止」，又容易反复打转烧掉一堆 Token。
4. **作者精力被草稿耗光。** 作者想花精力决定的是剧情走向、人物变化和节奏，不是一直盯着中间过程当监工。

下面这套方案直接复用 CrewDesk 现有的四块能力（**Git Wiki**、**PA 加专职 Worker 分工**、**带返工预算和人工审批门的 Workflow DAG**、**Rewind/Replay 回放分叉**），把长篇写作拆成一条可直接落地的流程。

![CrewDesk 长篇小说创作流水线：前台总编 PA、章节主笔、带 3 次返工预算的设定审校、作者终审门、档案员与 Git Wiki 设定集](../screenshots/novel-studio-pipeline-zh.svg)

## 第一步：用 Git Wiki 搭一本持续更新的设定集（Story Bible）

别把几万字的世界观塞进一段 System Prompt，也别全丢进黑盒向量库碰运气。在 CrewDesk 的 **Git Wiki**（`/wiki`）里建四个目录：

- `characters/`：主要角色每人一页 Markdown，记清说话口吻、伤势与状态、**角色本人知道什么、只有读者知道什么**，以及当前动机；
- `timeline/`：逐日时间线、两地之间的实际路程耗时，以及对应章回；
- `foreshadowing/`：伏笔账本，记清哪一章埋的、目前未回收还是已揭晓；
- `world-rules/`：底层硬规则（力量代价、地理限制、势力禁忌）。

CrewDesk 的 Wiki 本身是提交在 Git 里的纯 Markdown 文件：每次改动都有 diff，经 `raw/` 关联回具体章节，写入走带乐观锁校验的 **`wiki_patch`**，不怕并发写坏。顺手用 `/reminder_manage` 挂一个每周自动跑 `wiki_lint` 的定时巡检，哪条伏笔断链、哪个人物页久未更新，一眼就能扫出来。

![CrewDesk Git-Backed Wiki：按主题组织、带来源引用的结构化知识库](../screenshots/wiki.png)

## 第二步：拉起一支 4 人虚拟编辑部

先在 **Projects** 里绑定存放正文稿件的普通 Git 仓库（`chapters/ch-01.md`、`chapters/ch-02.md`……），再在 **Members** 里建四个角色，各自配独立 `SOUL.md`：

| 角色 | CrewDesk 层级 | 职责与代码级边界 |
|---|---|---|
| **总编（PA）** | 前台（禁用 bash 与写文件） | 陪你聊卷纲、拆章纲、定节奏；把每章目标建成可追踪的 **Requirement**（场景节拍、视角限制、必提伏笔）；代码层不允许直接改稿子。 |
| **章节主笔** | Worker（独立 Git 副本） | 先读相关 Wiki 设定页，在隔离分支 `agent/<runId>` 里写 `chapters/ch-N.md`，不碰 `main`。 |
| **设定与文风审校** | 二号 Worker（交付门） | 独立核对正文与 Wiki 设定集：查时间线算术、查角色认知越界、查漏掉的伏笔、查高频 AI 套话，输出严格 JSON 判定。 |
| **档案员** | Worker | **只在作者点批准后才运行**：提取本章新增的既成事实、伤势变化和伏笔状态，带章回引用用 `wiki_patch` 回写进 Wiki。 |

把**总编 PA 的写文件权限拿掉**，写小说时意外地顺手：你可以放心跟它聊半小时「要是男二在这里反水会怎样」，完全不用担心它误判意图、顺手把第八章正稿改掉。

## 第三步：配一条带返工预算和作者终审门的章节工作流

打开 **Work → Workflows**（`/workflows`），或直接让 PA 用 `/workflow_design` 生成，保存下面这份已通过 CrewDesk `parseWorkflow()` 校验的 `*.workflow.json`：

这条 DAG 有两个关键设计：
- **有预算的返工边（`rework`）**：`continuity_audit` 返回 `passed: false` 时，带着具体 `revisionNotes` 打回 `draft_chapter` 重改；**最多返工 3 次**（`onExhausted: "human"`），三次还过不了自动交给人拍板，不无限烧 Token。
- **人类终审门（`author_review`）**：审校通过后，流程停在 `waiting_human`，把审批表单推到 `/today`（配了飞书的话手机也能收到）。抽空读完这一章，选 `approve`（通过并回写设定集）、`revise`（带批注打回主笔）或 `hold`（暂存搁置）。

```json
{
  "version": 1,
  "id": "novel-chapter-pipeline",
  "meta": {
    "name": "Novel Chapter Pipeline",
    "description": "在共享 Git worktree 中起草章节，对照设定集做最多 3 次返工的独立审校，停在作者终审门，批准后自动回写设定集并推送主分支。",
    "tags": ["writing", "novel", "story-bible"]
  },
  "input": [
    { "key": "chapterId", "type": "string" },
    { "key": "chapterGoal", "type": "string" }
  ],
  "nodes": [
    { "id": "start", "type": "start" },
    {
      "id": "draft_chapter",
      "type": "agent",
      "agentId": "chapter-writer",
      "repo": "novel-project-id",
      "prompt": "Read Input (chapterId, chapterGoal) and the story bible (characters, timeline, active foreshadowing), then write the chapter into drafts/<chapterId>.md. If Input contains a rework field from continuity_audit or author_review, read rework.reason and fix every issue without flattening the voice. Do not run git push.",
      "output": [
        { "key": "draftPath", "type": "string" },
        { "key": "summary", "type": "string" }
      ]
    },
    {
      "id": "continuity_audit",
      "type": "agent",
      "agentId": "continuity-editor",
      "repo": "novel-project-id",
      "prompt": "Audit draftPath from Input against the story bible and previous chapters. Check timeline consistency, character voice/injuries/knowledge boundaries, dropped foreshadowing, and repetitive phrasing. Write the report under reports/ and return strict JSON. Do not edit drafts/ or run git push.",
      "output": [
        { "key": "passed", "type": "boolean" },
        { "key": "issues", "type": "string" },
        { "key": "reason", "type": "string" }
      ],
      "outputSchema": {
        "type": "object",
        "required": ["passed", "issues", "reason"],
        "properties": {
          "passed": { "type": "boolean" },
          "issues": { "type": "array", "items": { "type": "string" } },
          "reason": { "type": "string" }
        }
      }
    },
    {
      "id": "author_review",
      "type": "human",
      "question": "本章已通过设定审校。请查阅草稿与审校报告后拍板：approve（批准并回写设定集）、revise（带批注打回修改）或 hold（暂存搁置）。",
      "form": {
        "decision": {
          "type": "enum",
          "label": "终审决定",
          "options": ["approve", "revise", "hold"],
          "required": true
        },
        "notes": { "type": "textarea", "label": "作者修改意见（选填）", "required": false }
      }
    },
    {
      "id": "sync_story_bible",
      "type": "agent",
      "agentId": "story-archivist",
      "repo": "novel-project-id",
      "prompt": "Extract new canonical facts, character state changes, timeline entries, and planted/resolved foreshadowing from draftPath and update the wiki files with chapter citations. Do not run git push."
    },
    {
      "id": "publish_chapter",
      "type": "script",
      "repo": "novel-project-id",
      "runtime": "bun",
      "publish": {
        "message": "feat(novel): publish audited chapter and story bible sync"
      },
      "code": "export default async (ctx: Record<string, unknown>) => ({ published: true, chapterId: ctx.chapterId ?? \"\" });"
    },
    { "id": "done", "type": "end", "status": "published" },
    { "id": "held", "type": "end", "status": "held" }
  ],
  "edges": [
    { "from": "start", "to": "draft_chapter" },
    { "from": "draft_chapter", "to": "continuity_audit" },
    {
      "from": "continuity_audit",
      "to": "draft_chapter",
      "kind": "rework",
      "when": { "==": [{ "var": "continuity_audit.output.passed" }, false] },
      "budget": { "maxAttempts": 3, "onExhausted": "human" }
    },
    {
      "from": "continuity_audit",
      "to": "author_review",
      "when": { "==": [{ "var": "continuity_audit.output.passed" }, true] }
    },
    {
      "from": "author_review",
      "to": "draft_chapter",
      "kind": "rework",
      "when": { "==": [{ "var": "author_review.output.decision" }, "revise"] },
      "budget": { "maxAttempts": 5, "onExhausted": "human" }
    },
    {
      "from": "author_review",
      "to": "sync_story_bible",
      "when": { "==": [{ "var": "author_review.output.decision" }, "approve"] }
    },
    {
      "from": "author_review",
      "to": "held",
      "when": { "==": [{ "var": "author_review.output.decision" }, "hold"] }
    },
    { "from": "sync_story_bible", "to": "publish_chapter" },
    { "from": "publish_chapter", "to": "done" }
  ]
}
```

*(这份 JSON 已经过 `@chengchenccc/workflow` 的 `parseWorkflow()` 与路由引擎校验。贴进 `/workflows`，把三个 `agentId` 和 `repo` 换成你在 Members 与 Projects 里建好的 ID 就能跑。)*

![CrewDesk Workflow DAG 编辑器：Agent、Script 与人类审批门节点及条件分支](../screenshots/workflow-execution.png)

## 第四步：用 Rewind / Replay 对比关键章节的不同写法

假设第 12 章逻辑没毛病，但高潮那场对手戏火候差一点。不用推倒重来，也不怕弄丢初稿：

1. 点开主笔的那条 Run，触发 **Rewind / Replay**；
2. 调一个参数，比如换一个模型（对比 Claude Sonnet 和 DeepSeek 的叙事风格）、调高思考力度，或微调某段情绪要求；
3. 把分叉出的新版本和原分支并排对照，留更好的一版合并，再让档案员把定稿事实同步进 Wiki。

## 第五步：实际连载案例（《气泡常量》），再加一位「美术设定」Worker

上面这套流程不是纸上方案。我正用它连载一部开源硬科幻长篇 [**《气泡常量》（The Bubble Constant）**](https://github.com/Chengchcc/bubble-constant)，目前已跑完 10 / 18 章的起草、审校与 Wiki 回写，仓库里完整保留着 `STORY_BIBLE.md`、`wiki/` 伏笔状态机和逐章审稿报告。

因为 CrewDesk 用独立 `SOUL.md` 和 Skill 挂载隔离每个 Worker，把纯文字编辑部扩成图文并行的视觉设定流水线时，不用改动总编、主笔、审校或档案员：

1. 新增第五位 Worker **`美术设定`**，绑定同一个 `ai-novel` 项目，在 `.oma/skills/` 下挂载即梦画布 CLI Skill；
2. `美术设定` 读取 `STORY_BIBLE.md` 与 `wiki/characters/*.md`，生成 6 位核心角色的 **2K 定妆设定图**（Seedream 5.5），并把每位角色在画布中的节点 ID 写进 [`wiki/visual-bible.md`](https://github.com/Chengchcc/bubble-constant/blob/main/wiki/visual-bible.md)；
3. 写到关键高潮章节时，`美术设定` 通过画布上游引用锁定角色节点，生成 **16:9 概念图**，跨场景人物长相、穿搭和道具都能保持一致。

![《气泡常量》6 位核心角色 2K 设定图：林舟、苏漫、沈怀安、周野、唐棠、陈景明](../screenshots/novel-characters-sheet.jpg)

下面三张概念图都直接引用了上面的角色节点，同一批角色在多人对手戏和大场景里保持了较高的一致性：

![第二卷第 8 章概念剧照：雷雨夜城北废弃矿场 24 卡显卡阵前，林舟与苏漫面对五屏拓扑动物园](../screenshots/novel-scene-ch08-topology-zoo.jpg)

![第三卷第 10 章概念剧照：全墙红警下唯独平环亮起翡翠绿屏，穿土星 T 恤的周野攥住林舟肩膀，苏漫在机架旁猛然回头](../screenshots/novel-scene-ch10-flat-ring-green.jpg)

![第三卷第 12 章概念剧照：青海冷湖高原天文台黎明主控厅，陈景明、林舟、苏漫、周野站在十八亿光年宇宙相变气泡巨幕前](../screenshots/novel-scene-ch12-bubble-wall.jpg)

所有图片都归档在小说仓库的 `assets/` 目录，并回链到对应 `wiki/characters/*.md` 人物页。设定集从此兼顾文字与视觉设定，跟着章节一起更新。

## 开写第一章前的三条实在建议

- **`SOUL.md` 多写「不要什么」，少写空话。** 写「文笔优美」多半换来翻译腔。直接给主笔立禁令（比如「每段结尾不要强行升华」「动作后面不要补一句心理旁白」），再给审校配一份常见 AI 套话清单。
- **把「既成正史」和「脑洞草稿」分开。** 只允许档案员在作者点下 `approve` 之后改写 `/wiki`。没定案的想法留在对话或 Requirement 里，免得废弃支线污染后面章节。
- **把精力留给终审，不要盯过程。** 跑起来后关掉页面忙别的事就行，等 `/today` 或飞书提醒「第 N 章已过设定审校，待终审」，再坐下来读稿、定方向。

如果想继续了解 CrewDesk 如何按 ADR 0086 把确定性章节工作流与前台总编 PA 临场改向放在同一棵会话树上（审批门前临时想改前章伏笔也不丢现场），可以看下一篇：[Workflow 还是 Super Agent？同一棵会话树上的「手动驾驶」与「L3 自动驾驶」](../workflow-vs-super-agent/)。
