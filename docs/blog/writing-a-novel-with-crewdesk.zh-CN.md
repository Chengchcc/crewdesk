---
title: 用 CrewDesk 写长篇小说实战：活体 Git Wiki 设定集、二号审校门与可控返工工作流
description: 为什么单对话让 AI 写小说到第 5 章就会设定崩坏？分享一套可以直接照搬的 CrewDesk 长篇写作实战方案：Git Wiki 设定集、总编 PA + 主笔 + 审校分工、带返工预算的章节工作流 DAG，以及 Rewind/Replay 剧情分叉对比。
date: 2026-11-30
tags: 实战案例, 小说创作, Workflow DAG, Git Wiki, CrewDesk
image: screenshots/novel-studio-pipeline-zh.svg
---

# 用 CrewDesk 写长篇小说实战：活体 Git Wiki 设定集、二号审校门与可控返工工作流

[CrewDesk](https://github.com/Chengchcc/crewdesk) 最初是为研发团队设计的，但后来发现，**写长篇小说恰恰是检验多 Agent 系统最好的一块试金石**。

一本十万字以上的小说，在单对话 Agent 面前暴露出来的死穴，和大型代码仓库几乎一模一样：

1. **过了第五章就开始失忆吃书。** 早期章节滚出上下文窗口后，第三章刚摔断左手腕的主角，第九章突然双手挥刀；原本要走三天的雪山路，写着写着变成一下午就到了。
2. **自己写完自己审，根本查不出毛病。** 让刚写完一章的同一个模型“检查有没有逻辑漏洞和 AI 套话”，它大概率会顺着自己的惯性点头说好。
3. **随手覆盖好稿子，或者改稿死循环。** 让一个全能对话直接改正文文件，经常把你本来挺满意的段落改平；让它“改到满意为止”，又容易原地打转烧掉一堆 Token。
4. **作者精力被中间草稿耗光。** 你想花精力决定的是剧情走向、人物弧光和节奏张力，不是盯着满屏中间思考过程当监工。

下面这套方案完全复用 CrewDesk 现有的四个能力——**Git Wiki**、**PA + 专职 Worker 分工**、**带返工预算与人类审批门的 Workflow DAG**，以及 **Rewind/Replay 回放分叉**——把写长篇拆成一条你随时能照搬落地的流水线。

![CrewDesk 长篇小说创作流水线：前台总编 PA、章节主笔、带 3 次返工预算的设定审校、作者终审门、档案员与活体 Git Wiki 设定集](../screenshots/novel-studio-pipeline-zh.svg)

## 第一步：把 Git Wiki 变成「活体设定集（Story Bible）」

别再把几万字的世界观设定塞进一段 System Prompt，也别全丢进黑盒向量库里碰运气。直接在 CrewDesk 的 **Git Wiki**（`/wiki`）里建四个目录：

- `characters/`：每个主要角色一页 Markdown，记清说话口吻、当前伤势/状态、**角色本人知道什么 vs 只有读者知道什么**、当前动机；
- `timeline/`：逐日时间线、地点之间的真实路程耗时，以及对应章回锚点；
- `foreshadowing/`：伏笔账本——哪一章埋的、目前是未回收还是已揭晓；
- `world-rules/`：底层硬规则（力量体系代价、地理限制、势力禁忌）。

CrewDesk 的 Wiki 本身就是提交在 Git 里的纯 Markdown 文件：每次更新都有清晰 diff，通过 `raw/` 关联回具体章节来源，写入走带乐观锁校验的 **`wiki_patch`**，不怕并发写坏。再顺手用 `/reminder_manage` 挂一个每周自动跑 `wiki_lint` 的定时巡检，哪条伏笔断链、哪个人物页久未更新一眼就能扫出来。

![CrewDesk Git-Backed Wiki：按主题组织、带来源引用的结构化知识库](../screenshots/wiki.png)

## 第二步：拉起一支 4 人虚拟编辑部

先在 **Projects** 里绑定一个存放正文稿件的普通 Git 仓库（`chapters/ch-01.md`、`chapters/ch-02.md`……），然后在 **Members** 里建四个角色（各自配独立 `SOUL.md`）：

| 角色 | CrewDesk 层级 | 职责与代码级硬边界 |
|---|---|---|
| **总编（PA）** | 前台（物理禁用 bash 与写文件） | 陪你聊卷纲、拆章纲、定节奏；把每一章目标建成可追踪的 **Requirement**（场景节拍、视角限制、必提伏笔）；**物理上不能直接改你的稿子**。 |
| **章节主笔** | Worker（独立 Git 副本） | 先读相关 Wiki 设定页，在隔离分支 `agent/<runId>` 里写 `chapters/ch-N.md`，绝不直接碰 `main`。 |
| **设定与文风审校** | 二号 Worker（交付门） | 独立核对正文与 Wiki 设定集：查时间线算术、查角色认知越界、查遗漏伏笔、查高频 AI 套话，输出严格 JSON 判定。 |
| **档案员** | Worker | **只在你点批准之后才运行**——提取本章新增的既成事实、伤势变化和伏笔状态，带章回引用用 `wiki_patch` 回写进 Wiki。 |

把**总编 PA 的写文件权限物理拿掉**，在创作场景里意外地好用：你可以放心跟它天马行空讨论半小时“要是男二在这里反水会怎么样”，完全不用担心它误解意思、顺手把第八章正稿给你改了。

## 第三步：配一条带「返工预算」和「作者终审门」的章节工作流

打开 **Work → Workflows**（`/workflows`），或者在侧边栏里直接让 PA 用 `/workflow_design` 帮你生成，保存下面这份已经通过 CrewDesk `parseWorkflow()` 强校验的 `*.workflow.json`：

这条 DAG 有两个特别关键的设计：
- **有预算的返工边（`rework`）**：只要 `continuity_audit` 返回 `passed: false`，就会带着具体 `revisionNotes` 打回 `draft_chapter` 重改；但**最多返工 3 次**（`onExhausted: "human"`），三次还过不了自动交给你拍板，绝不无限烧 Token。
- **人类终审门（`author_review`）**：审校通过后，流程自动停在 `waiting_human`，把审批表单推到 `/today`（配了飞书的话手机上也能收到）。你抽空看完这一章，选 `approve`（通过并回写设定集）、`revise`（带批注打回主笔）或 `hold`（暂存搁置）。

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

*(上面这份 JSON 已经过 `@chengchenccc/workflow` 的 `parseWorkflow()` 与路由引擎实测校验，直接粘贴进 `/workflows`，把三个 `agentId` 和 `repo` 换成你在 Members / Projects 里建好的 ID 就能跑。)*

![CrewDesk Workflow DAG 编辑器：Agent、Script 与人类审批门节点及条件分支](../screenshots/workflow-execution.png)

## 第四步：用 Rewind / Replay 对比关键章节的不同写法

假设第 12 章逻辑没毛病，但高潮那场对手戏你总觉得火候差了一点。不用推倒重来，也不用怕把初稿弄丢：

1. 点开主笔的那条 Run，触发 **Rewind / Replay**；
2. 调一个旋钮——比如切一个模型（对比 Claude Sonnet 和 DeepSeek 的叙事质感）、调高思考力度，或者微调某一段的情绪指令；
3. 把分叉出来的新版本和原分支并排对照，留更有张力的那一版合并，再让档案员把定稿事实同步进 Wiki。

## 第五步：真实实产案例（《气泡常量》）——加一位「美术设定」Worker

上面这套架构不是纸上谈兵。我们正在用它真实连载一部开源硬科幻长篇 [**《气泡常量》（The Bubble Constant）**](https://github.com/Chengchcc/bubble-constant)（目前已走完 10 / 18 章的起草、审校与 Wiki 闸门回写，仓库里完整保留了 `STORY_BIBLE.md`、`wiki/` 伏笔状态机与逐章审稿报告）。

因为 CrewDesk 用独立 `SOUL.md` 和 Skill 挂载隔离每个 Worker，把纯文字编辑部升级成**图文并行的视觉设定流水线**时，完全不需要改动总编、主笔、审校或档案员：

1. 新增第五位 Worker **`美术设定`**，绑定到同一个 `ai-novel` 项目，并在其 `.oma/skills/` 下挂载即梦画布 CLI Skill；
2. `美术设定` 直接读取 `STORY_BIBLE.md` 与 `wiki/characters/*.md`，生成 6 位核心角色的 **2K 定妆设定图**（Seedream 5.5），并把每位角色在画布中的锁定节点 ID 写进 [`wiki/visual-bible.md`](https://github.com/Chengchcc/bubble-constant/blob/main/wiki/visual-bible.md)；
3. 每当写到关键高潮章节，`美术设定` 通过画布上游引用显式锁定角色节点，产出 **16:9 电影剧照级概念图**——跨场景人脸、穿搭与道具高度统一。

![《气泡常量》6 位核心角色 2K 设定图：林舟、苏漫、沈怀安、周野、唐棠、陈景明](../screenshots/novel-characters-sheet.jpg)

下面三张关键情节概念图全部直接引用上述角色节点生成，可以看到同一批角色在多人对手戏与宏大场景中保持了极高的一致性：

![第二卷第 8 章概念剧照：雷雨夜城北废弃矿场 24 卡显卡阵前，林舟与苏漫面对五屏拓扑动物园](../screenshots/novel-scene-ch08-topology-zoo.jpg)

![第三卷第 10 章概念剧照：全墙红警下唯独平环亮起翡翠绿屏，穿土星 T 恤的周野攥住林舟肩膀，苏漫在机架旁猛然回头](../screenshots/novel-scene-ch10-flat-ring-green.jpg)

![第三卷第 12 章概念剧照：青海冷湖高原天文台黎明主控厅，陈景明、林舟、苏漫、周野站在十八亿光年宇宙相变气泡巨幕前](../screenshots/novel-scene-ch12-bubble-wall.jpg)

所有图片均已自动归档到小说仓库的 `assets/` 目录并回链到对应 `wiki/characters/*.md` 人物页——活体设定集从此不再只是纯文本，而是随剧情同步演进的「文字 + 视觉」单一事实源。

## 开写第一章前的三条实在建议

- **`SOUL.md` 里多写“不要什么”，少写空话。** 写“文笔优美”只会换来千篇一律的翻译腔。直接给主笔写明禁令（比如“禁止每段结尾强行升华”“动作之后不要再补一句心理旁白解释”），同时给审校配一份常见 AI 套话黑名单。
- **把「既成正史」和「脑洞草稿」彻底分开。** 只允许档案员在你点下 `approve` 之后改写 `/wiki`。没定案的脑洞留在对话或 Requirement 里，绝不让废弃支线污染后面章节的上下文。
- **把注意力留给终审，不要盯过程。** 跑起来之后你完全可以关掉页面去忙别的事，等 `/today` 或飞书提醒你“第 N 章已过设定审校，待终审”，再坐下来安心读稿、定方向。

如果想进一步了解 CrewDesk 如何按 ADR 0086 把「确定性章节工作流」与「前台总编 PA 临场变向」统一在同一棵会话树上（审批门前临时想改前章伏笔也不丢现场），可以继续看：[Workflow 还是 Super Agent？同一棵会话树上的「手动驾驶」与「L3 自动驾驶」](../workflow-vs-super-agent/)。
