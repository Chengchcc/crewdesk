---
title: 用多 Agent 写十万字小说：为什么单对话到第 5 章就吃书，以及怎么用 Git Wiki 和审校工作流解决
description: 写长篇小说暴露出的上下文失忆、自审放水与误改原稿问题，和大型代码库几乎一样。分享我连载开源科幻长篇《气泡常量》（10 / 18 章）的实战做法：Git Wiki 设定集、4 角色隔离、带返工预算的审校工作流、视觉设定一致性与 AI 写作的真实边界。
date: 2026-11-30
tags: 实战案例, 小说创作, Workflow DAG, Git Wiki
image: screenshots/novel-studio-pipeline-zh.svg
---

# 用多 Agent 写十万字小说：为什么单对话到第 5 章就吃书，以及怎么用 Git Wiki 和审校工作流解决

[CrewDesk](https://github.com/Chengchcc/crewdesk) 最初是为研发写的，后来我拿它连载了一部开源硬科幻长篇 [**《气泡常量》（The Bubble Constant）**](https://github.com/Chengchcc/bubble-constant)（目前已跑完 10 / 18 章），意外发现长篇小说其实是检验多 Agent 系统最直白的场景。

原因很现实：一本十万字以上的小说，在单对话 Agent 面前暴露出的毛病，和大型代码仓库几乎一模一样：

1. **过了第 5 章就开始吃书。** 早期章节滚出上下文窗口后，第 3 章摔断左手腕的主角，第 9 章突然双手挥刀；原本要走三天的雪山路，写着写着变成一下午就到了。
2. **自己写完自己审，查不出毛病。** 让刚写完一章的同一个模型检查逻辑漏洞和 AI 套话，它多半会顺着自己的思路点头通过。
3. **随手改坏好稿子，或者改稿兜圈子。** 全能对话直接改草稿文件，常把写得不错的段落改平；让它「改到满意为止」，又容易空转烧 Token。
4. **作者精力被中间草稿耗光。** 人想决定的是剧情走向和人物弧光，不是盯着满屏草稿当监工。

下面这套做法不绑定任何玄学提示词，本质是把软件工程里的「单一事实源 + 角色隔离 + 带预算返工 + 版本分支」搬到了长篇写作里。

![长篇小说创作流水线：前台总编 PA、章节主笔、带 3 次返工预算的设定审校、作者终审门、档案员与 Git Wiki 设定集](../screenshots/novel-studio-pipeline-zh.svg)

## 一、把设定集做成 Git 里的结构化 Markdown，而不是塞进 System Prompt

几万字的世界观塞进 System Prompt 会撑爆上下文，丢进黑盒向量库又经常捞出过时草稿。我在 Git Wiki（`/wiki`）里把设定拆成四个目录，每次改动都走 Git 提交和 CAS 版本校验：

- `characters/`：主要角色每人一页，记清说话口吻、当前伤势与状态、**角色本人知道什么、只有读者知道什么**，以及当下动机；
- `timeline/`：逐日时间线、地点之间的实际路程耗时与章回锚点；
- `foreshadowing/`：伏笔账本，标明哪一章埋下、目前未回收还是已揭晓；
- `world-rules/`：底层硬规则（代价、地理限制、势力禁忌）。

最关键的一条纪律是**把「既成正史」和「脑洞草稿」分开**：只有作者在终审门点下 `approve` 之后，才允许档案员把本章新增的事实带章回引用写回 Wiki。没定案的支线留在对话里，不污染后面章节。

![Git Wiki 设定集界面：按主题分类、带来源引用与巡检检查](../screenshots/wiki.png)

## 二、把编辑部拆成四个权限隔离的角色

正文稿件放在普通 Git 仓库（`drafts/ch-01.md` 等），团队拆成四个各自配独立 `SOUL.md` 的角色：

| 角色 | 权限边界 | 负责什么 |
|---|---|---|
| **总编（前台 PA）** | 代码层禁用 `bash` 与写文件 | 陪作者聊卷纲、拆章纲、建可追踪的章节目标；因为物理上不能改稿，放心讨论「男二反水会怎样」也不怕它顺手改坏正稿。 |
| **章节主笔** | Worker（独立分支） | 先读相关 Wiki 设定页，在隔离分支里写正文，不碰主干。 |
| **设定与文风审校** | 二号 Worker（只读正文） | 独立核对草稿与设定集：查时间线算术、查角色认知越界、查漏伏笔、查高频 AI 套话，输出严格 JSON 判定（`passed`、`issues`、`reason`）。 |
| **档案员** | Worker（仅批准后运行） | 提取定稿新增的既成事实、伤势变化和伏笔状态，带章回引用回写 Wiki。 |

## 三、用「带预算返工 + 作者终审门」的 DAG 管住改稿循环

单靠提示词让主笔和审校互审，很容易陷入死循环。我用一份无环工作流定义把章节生产固定下来，核心就两条返工边加一道人工终审门（已通过 `@chengchenccc/workflow` 校验）：

```json
{
  "id": "novel-chapter-pipeline",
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
    { "from": "sync_story_bible", "to": "publish_chapter" },
    { "from": "publish_chapter", "to": "done" }
  ]
}
```

审校不通过时，带着具体 `reason` 打回主笔重改，最多 3 次；三次还过不了自动停在人工预算门，防止空烧额度。审校通过后停在 `author_review`，通知发到待办收件箱或飞书，作者抽空读完再拍板 `approve`、`revise` 或 `hold`。

如果某一章逻辑没毛病，只是高潮对手戏火候差一点，可以对主笔那次 Run 触发 **Rewind / Replay**：换个模型或微调一段情绪指令，把分叉出的两版并排对照，留更好的那一版合并。

![Workflow DAG 编辑器：起草、审校返工边、作者终审门与归档发布节点](../screenshots/workflow-execution.png)

## 四、真实连载《气泡常量》：无侵入加一位「美术设定」Worker

在连载 [**《气泡常量》**](https://github.com/Chengchcc/bubble-constant) 到第 10 章时，我想给关键角色和场景配统一画风的概念图。因为每个 Worker 靠独立 `SOUL.md` 和 Skill 隔离，加一位 **`美术设定`** Worker 时，完全不用碰总编、主笔、审校或档案员：

1. 给 `美术设定` 挂载画布 CLI Skill，读取 `STORY_BIBLE.md` 与 `wiki/characters/*.md`；
2. 先生成 6 位核心角色的 2K 定妆设定图，把画布里锁定的角色节点 ID 记进 [`wiki/visual-bible.md`](https://github.com/Chengchcc/bubble-constant/blob/main/wiki/visual-bible.md)；
3. 画关键章节剧照时显式引用这些角色节点，保证跨场景人脸、穿搭和道具一致，图片归档进仓库 `assets/` 并回链人物页。

![《气泡常量》6 位核心角色 2K 设定图：林舟、苏漫、沈怀安、周野、唐棠、陈景明](../screenshots/novel-characters-sheet.jpg)

下面三张关键情节概念图都直接引用了上面的角色节点：

![第二卷第 8 章概念剧照：雷雨夜城北废弃矿场 24 卡显卡阵前，林舟与苏漫面对五屏拓扑动物园](../screenshots/novel-scene-ch08-topology-zoo.jpg)

![第三卷第 10 章概念剧照：全墙红警下唯独平环亮起翡翠绿屏，穿土星 T 恤的周野攥住林舟肩膀，苏漫在机架旁猛然回头](../screenshots/novel-scene-ch10-flat-ring-green.jpg)

![第三卷第 12 章概念剧照：青海冷湖高原天文台黎明主控厅，陈景明、林舟、苏漫、周野站在十八亿光年宇宙相变气泡巨幕前](../screenshots/novel-scene-ch12-bubble-wall.jpg)

## 五、跑完 10 章后的三条实在经验与局限

1. **`SOUL.md` 多写「不要什么」，少写形容词。** 写「文笔优美」多半换来翻译腔；直接写硬禁令（比如「每段结尾不要强行升华」「动作后面不要补一句心理旁白」），再给审校配一份高频 AI 套话清单，效果立竿见影。
2. **设定审校能防吃书，但替代不了作者的审美判断。** 机器擅长查时间线算术、人物伤势和伏笔遗漏，却很难自己判断一场戏「张力够不够」「人物有没有真活起来」。这也是为什么终审门必须留在人手里。
3. **长篇后期仍会遇到文风趋平的问题。** 连续多轮让审校打回重改，有时会把初稿里鲜活的句子磨平，所以主笔提示词里要明确写上「修正问题时不磨平原文语感」，关键章节最好保留 Rewind / Replay 对比初稿。

---

**延伸阅读：**
- 公开连载仓库：[《气泡常量》（The Bubble Constant）](https://github.com/Chengchcc/bubble-constant)
- [Open Loop 与 Closed Loop：从 Loop Engineering 看 Workflow 和 Super Agent 的边界](../workflow-vs-super-agent/)
- [LLM Wiki 与 Agent 知识管理：保留适用语境、使用中纠错，以及召回与维护的边界](../llm-wiki-vs-rag-memory/)
