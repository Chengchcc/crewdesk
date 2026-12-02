---
title: LLM Wiki 与 Agent 知识管理：保留适用语境、使用中纠错，以及召回与维护的边界
description: 从一场评审 Agent 知识管理的讨论出发，梳理 LLM Wiki 真正值得关注的问题：为什么原子知识必须保留完整适用语境、为什么知识质量要在使用中检验（meaning in use）、为什么链接与多套任务索引优于固定目录树，以及「侧重召回原文」与「侧重维护知识」之间尚未解决的边界。
date: 2026-12-02
tags: LLM Wiki, RAG, 知识管理, Agent Memory, 上下文工程
image: screenshots/llm-wiki-vs-rag-memory-zh.svg
---

# LLM Wiki 与 Agent 知识管理：保留适用语境、使用中纠错，以及召回与维护的边界

我最初系统了解 **LLM Wiki**，是因为听了一场关于「如何让评审 Agent 的知识库在使用中持续完善」的讲座。

在这之前，我在自己的多 Agent 项目 [CrewDesk](https://github.com/Chengchcc/crewdesk) 里走的是最常见的路：接一套带 Embedding 的向量知识包，再加一套本地 SQLite 向量记忆库。用下来却很别扭，知识包几乎没人维护，库里一直只有 2 条内置数据；而我自己记架构决定和故障复盘，最后全写进了 Git 里的 Markdown。

那场讲座前半段聊怎么给评审 Agent 补上知识反馈机制，后半段则把问题推深了一层：**知识管理真正要解决的，不是「选 Markdown 还是选向量库」，而是怎么保留知识的适用语境、怎么让知识在真实使用中被纠错，以及「维护知识」和「优化召回」的边界到底划在哪里。**

这篇笔记沿着那场讨论的骨架整理而成，顺带穿插了我把这套思路写进 Git Wiki 代码后的实测和取舍。

![LLM Wiki 与 RAG 记忆架构对比：纯 RAG 查询时拼凑，Git Wiki 写入时编译，并在需要时叠加线索门控与混合索引](../screenshots/llm-wiki-vs-rag-memory-zh.svg)

## 一、先打破一个伪对立：Wiki 与 RAG 不必二选一

讨论 Agent 知识库时，常见误区是把 LLM Wiki 和 RAG 摆到对立面。其实 Wiki 同样可以是模型引用外部知识的一种方式，两者根本不在同一层竞争。真正的差别在于：**推理与整理发生在哪一步？**

对照 [Andrej Karpathy 的 LLM Wiki 思路稿](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) 与 [Vishal Mysore 的三方对比](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)，可以把三类常见做法放在一起看：

| 对比项 | 纯 RAG | Agent Memory | LLM Wiki |
|---|---|---|---|
| 回答的问题 | 原始文档里写了什么 | 这个用户说过什么 | 关于这个主题目前已知什么 |
| 推理时机 | 查询时（每次临时重算） | 写入抽事实，查询再取回 | 写入与维护时（整理一次，反复复用） |
| 持久化方式 | 默认无状态 | 按用户留存偏好与历史 | 领域知识持续累积演化 |
| 常见短板 | 切块丢语境，新旧切片打架 | 懂用户，不懂领域文档 | 写入出错会扩散，依赖持续维护 |

讲座前半段给出的基础框架其实很务实，并不要求把现有 Agent 推倒重做，而是补上原本缺失的反馈闭环：

1. **原始资料保持只读，作为事实来源。** 知识库只记录来源链接和引用，不直接改写原始资料。
2. **在原文之上维护可读、可编辑、可版本管理的 Markdown Wiki。** 整理出原子知识、摘要和交叉链接，减少每次提问都从零检索、重新理解的重复工作。
3. **补齐操作日志、问答沉淀与反馈回写。** 把任务中经过确认的优质判断写回知识库；发现偏差时，直接修正知识页。
4. **用巡检暴露陈旧、矛盾与断链。** 由 AI 辅助生成修改草稿，再交给人检查确认。

但走到这里，现场马上冒出一个尖锐的质疑：**把知识精细抽出来建图、写 Wiki，比起直接把相关原文召回给模型现读，在真实评审任务里到底多带来多少收益？** 这个问题引出了后半段更有价值的思考。

## 二、知识整理最容易丢的东西：适用语境与真正的「原子化」

知识经过整理之后，还剩多少真正有用的信息？这是比「用不用 Wiki」更核心的问题。

很多系统做知识抽取时，习惯把文档拆成「实体、属性、关系」三元组，或者按固定长度切成 512 Token 的切片。这种拆法很容易**丢掉适用语境**。同一个概念，在不同业务区域、不同合规环境或不同运行模式下，含义和用法可能完全不同。模型知道一个词的通用定义，并不代表它知道眼前这个任务该采用哪一种解释。

在技术与合规评审里，这一点尤其要命：光知道某项规则或某个系统是什么还不够，必须知道它在**当前场景下如何适用**。

由此可以推出一条很清晰的设计标准：**原子知识的单位，不是一个实体名，也不是越短越好，而是一条带有完整适用条件的最小独立陈述。**

判断一条陈述够不够「原子」，试着删掉里面的关键限定词，看意思会不会变：

- 比如「某类商业化数据在美国数据主权场景下允许部分豁免」：
  - 去掉「美国」，适用范围变了；
  - 去掉「数据主权场景」，业务背景变了；
  - 去掉「部分」，结论的程度也变了。
- 放到工程实践里也一样。我在 CrewDesk 里踩过一个真实安全坑：本地单机 CLI 模式下，允许自动把 Agent 写的 `.oma/memory/learned.md` 同步进本地记忆库；但在服务端多 Agent 模式下必须禁止，否则代码库或子 Worker 写入的不可信内容就会变成持久提示词注入。如果只记一句「禁止自动同步 `learned.md`」，丢掉「仅限服务端多 Agent 模式」这个语境，本地 CLI 的开发就会被误导。

所以原子知识完全可以是一句不短的话，只要它能在独立语境下把边界说清。落到 Markdown 文件里，我在 Frontmatter 里强制要求写清来源（`sources`）与替代链（`supersedes`），正文开头直接点明适用范围：

```markdown
---
title: 长期记忆写入边界
maintainedBy: pa
status: confirmed
updated: 2026-11-23T08:12:00.000Z
sources:
  - conversation:conv_01J...:140-168
  - file:raw/files/security-review.md
supersedes:
  - decisions/auto-backfill-learned-md.md
---

适用范围：仅针对服务端多 Agent 派单路径（本地单机 CLI 模式仍保留自动回灌）。

服务端不自动同步工作区里的 `.oma/memory/learned.md`。
产品级长期记忆只允许由 `authorization === "user"` 的回合通过 `remember` 写入
`personal/<agentId>/memories.md`，详见 [[PA 权限模型]]。
```

原始对话在 `raw/conversations/` 里只留 `conversation: <id>` 和账本序号区间指针，不拷贝聊天全文；旧结论被推翻时标成 `superseded` 并挂上 `supersedes`。这样无论人读还是模型查，语境、来路和版本演进都在同一页里。

## 三、知识质量要在使用中检验（meaning in use），短期仍离不开人纠错

传统团队 Wiki 为什么总是写完半年就荒废？

很多人归咎于写文档太费劲，以为换 LLM 来写就能解决。那场讨论点出了更真实的根因：**创作者与使用者之间缺少有效反馈。** 写文档的人本身已经懂了，很少再回头读；真正在具体任务里依赖文档、发现条件过时或结论出错的人，却没有顺手的反馈和修改渠道。即便 LLM 把写作成本打到接近零，这种脱节也不会自己消失。

知识是否准确、完整、适用，只能通过实际任务检验，也就是 **meaning in use**。靠模型定期巡检远远不够。

我在代码里实现 `wiki_lint` 时对此感触很深。写入页面时，后端会立刻跑一遍 `findingsFor()`，把结构问题当场退回给写入方：

```ts
function findingsFor(page: WikiPage, pages: readonly WikiPage[]): WikiLintFinding[] {
  const out: WikiLintFinding[] = [];
  if (page.frontmatter.sources.length === 0) {
    out.push({ code: "unsourced", path: page.path, detail: "no sources" });
  }
  const linked = pages.some(
    (other) => other.path !== page.path && findLinkAt(other.body, [page.path, page.frontmatter.title]) >= 0,
  );
  if (!linked) {
    out.push({ code: "orphan", path: page.path, detail: "no inbound links" });
  }
  return out;
}
```

这套检查确实能把缺来源、孤儿页、悬空替代链拦在写入当场，但**它只管结构，管不了语义**。一条来源齐全、双链完整的知识，放到新场景里照样可能过时或用偏。

更现实的是，全自动闭环目前也跑不通。讲座里提到一个实测教训：尝试让 Agent 带着目标反复学习、自评、改写知识页，结果模型很难可靠判断「已经足够好了」，最后只能靠限制迭代轮数强行退出。

因此短期内，领域知识的质量判断仍需要人介入：使用者在任务里发现结论不适用时，不只是给答案点个赞或踩，而是能顺着 `sources` 查原文、排查原因、提出修正甚至直接改页。这在小团队里可行，但对使用者的参与意愿要求并不低。

既然人和 Agent 会共同维护同一份 Markdown，工程上就必须守住一条底线：**Agent 后台整理不能静默覆盖人的手工修改。** 我在写入路径上加了一层按页串行队列和 16 位 `sha256` 乐观锁（CAS），调用方更新时必须传上次读到的 `expectedRevision`：

```ts
return withPageLock(input.path, async () => {
  const current = readPage(input.path);
  if (input.expectedRevision !== (current?.revision ?? null)) {
    // 期间若有人通过 Git 改过或并发先写，拒写并返回最新正文让调用方重读合并
    return { ok: false, reason: "conflict", current };
  }
  // sources 与 supersedes 只做并集合并，防止误删原有出处
  store.write(input.path, serializePage({ path: input.path, frontmatter, body }), {
    author: input.agentId,
    summary: `wiki: update ${input.path}`,
  });
  return { ok: true, page: readPage(input.path) };
});
```

所有改动落成普通 Git commit，人随时能看 diff、改错或回滚。

![Git Wiki 界面：按主题查看已整理页面、来源引用与双链关系](../screenshots/wiki.png)

## 四、获取与组织知识：带着目标学，靠链接与多套索引演化

落到日常运转，马上会撞上一对天然矛盾：
- **没有明确目标**，抽取出来的知识泛泛而谈，抓不住适用语境；
- **只盯眼前目标**，又会把原文里以后有用的关联信息全滤掉。

那场讨论给出的处理思路很实用：**获取时允许知识暂时不全面，使用时再持续验证、补充和调整。** 同一块知识可以从不同目标出发反复学习，比如先从业务评审视角看一遍，再从工程实现或线上维护视角补一遍，把不同视角的理解逐步融合；学习过程中在原文里顺手发现、眼下暂时用不到的关联知识，也不必立刻丢弃（注意这里是保留已有资料中的关联内容，而不是让模型凭空编新知识）。

这顺带引出了组织结构上的反思：**固定目录树未必是最好的长期形态。**

我现在的 Git Wiki 还分了 `projects/`、`decisions/`、`concepts/`、`lessons/` 几个目录，顶部只有一份全库共用的 `index.md`。几十到几百页时很顺手，但目录树有个根本局限：它提前替你选定了一种分类视角，而同一条带语境的知识往往同时属于多个任务场景。

更长远的组织方向有三条：
1. **用双向链接把知识点连起来**，不强迫每条知识只能归属一个目录。
2. **针对不同任务维护多套索引**，索引跟着使用反馈调，不必为了迁就检索去拆碎知识页本身的语境。
3. **允许合并、拆分甚至重构旧知识**，而不是只往库里不断追加新文件。

至于检索层怎么配合，我的做法是把「要不要召回」和「怎么索引」收成薄薄一层：
- 先用代码正则扫一遍中英文回指词（如 `刚才`、`上次`、英文带 `\b` 边界的 `this`/`it` 防止误命中 `commit`/`edit`）和精确标识符（PR 号、文件路径、错误码），确认需要上下文时才触发召回，返回 `{ hits, searched, skipped }` 明确区分「没查」「查不到」「查了没中」。
- 当知识库超过千页、单份索引扫不动时，再把混合检索（向量余弦 + 关键词，CJK 绕过 SQLite FTS5 `unicode61` 盲区，用 RRF `K = 60` 融合，并在模型不可用时自动退回纯关键词）直接叠在 Wiki 上当作可重建索引，不另起第二套知识库。

## 五、尚未解决的根本分歧：侧重召回原文，还是侧重维护知识

这场讨论最有价值的地方，在于它没有强行给一个「大一统答案」，而是把最后真正卡住大家的分歧坦诚摆了出来：

| 路线 | 核心主张 | 必须回答的问题 |
|---|---|---|
| **侧重召回原文** | 维护者不应自行定义知识，主要任务是找到最相关、可信的原始资料交给模型现读，效果直接看任务解没解决。 | 跨多份长文档做综合评审时，每次重算的成本、一致性和纠错沉淀怎么解决？ |
| **侧重知识维护** | 需要沉淀面向具体语境的理解；使用者在任务中发现问题后参与排查和修正，推动知识库演进。 | 谁有权修正结论？怎么守住权威原文不被编译稿覆盖？维护成本相比直接召回原文究竟换回多少收益？ |

到今天为止，这两条路线在工程上都没有绝对的胜负。

如果按数据形态和团队条件做现阶段取舍，可以粗略分成几种情况：
- **十万级工单、原始日志、海量 PDF 与法规库**：语料太大、变动太快，老老实实走**侧重召回原文**的混合 RAG（BM25 + 向量 + Rerank）。
- **10 到 1,000 页会持续演化的团队决策、评审经验、项目约定**：值得试 **LLM Wiki**，但前提是团队愿意承担「使用中纠错」的轻维护习惯，并用 `raw/` 原文指针、`sources` / `supersedes` 和 CAS 锁守住权威来源与人工改动。
- **Wiki 长到上千页之后**：把混合检索当作可重建的索引层叠在 Wiki 上，而不是退回两套互不打通的系统。

回头看，那场讲座真正留给我的并不是某套固定实现，而是一句更朴素的判断：**带着具体目标获取知识，把适用条件完整留下来；承认初期认识必然不完整，再靠真实任务里的使用与反馈一点点修准。** 这套知识管理思路还在演化中，离定型还早，但至少比把所有资料盲目切块塞进向量库，更接近真实工程里知识生长的样子。

---

**参考与源码：**
- 外部阅读：[Karpathy LLM Wiki Gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) · [Vishal Mysore: RAG vs. Agent Memory vs. LLM Wiki](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)
- 文中代码出处：[wiki/domain.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/wiki/domain.ts) · [wiki/service.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/wiki/service.ts) · [recall/cues.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/recall/cues.ts) · [embedding/vector-recall.ts](https://github.com/Chengchcc/crewdesk/blob/master/packages/embedding/src/vector-recall.ts)
- 相关决策记录：[ADR 0078](../adr/0078-one-knowledge-surface.md) · [ADR 0065](../adr/0065-memory-producer.md) · [ADR 0058](../adr/0058-unified-recall.md)
