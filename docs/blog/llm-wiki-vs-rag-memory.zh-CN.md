---
title: RAG、Agent Memory 还是 LLM Wiki：为什么 CrewDesk 删掉向量知识包，改用 Git Wiki
description: RAG、Agent Memory 与 LLM Wiki 的差别不在工具选型，而在推理发生在哪一步。本文复盘 CrewDesk 删掉向量知识包（ADR 0078）、把个人记忆收进 Git Wiki（ADR 0065 / 0074）、同时保留线索门控统一召回与混合检索（ADR 0058）的取舍。
date: 2026-12-02
tags: LLM Wiki, RAG, Agent Memory, 统一召回, ADR 0078, CrewDesk
image: screenshots/llm-wiki-vs-rag-memory-zh.svg
---

# RAG、Agent Memory 还是 LLM Wiki：为什么 CrewDesk 删掉向量知识包，改用 Git Wiki

做 Agent 做到一定阶段，多半会绕过同一圈路：

先上 **RAG**。检索指标看着不错，答出来的东西却零散，上周刚推翻的方案，模型照样翻出旧文档照本宣科。接着补一套 **Agent Memory**，记住了用户偏好 Bun 不喜欢 Node，可碰到跨几次故障才定下来的架构决策，或者写到第 10 章的长篇小说设定，还是顾头不顾尾。后来读到 [Andrej Karpathy 的 LLM Wiki 笔记](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)，又看到 [Vishal Mysore 的三方对比](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)，回头一看，项目里已经同时养着三套知识与记忆库，光维护就吃掉大半精力。

开发 [CrewDesk](https://github.com/Chengchcc/crewdesk) 时，这三条路我都走过一遍：带向量检索的知识包（[ADR 0022](../adr/0022-mcp-catalog-and-knowledge-packs.md)）、SQLite 向量加全文混合记忆库（`packages/embedding`，[ADR 0064](../adr/0064-memory-cross-process.md)），以及落在 Git 里的 LLM Wiki（[ADR 0074](../adr/0074-super-assistant-model.md)）。跑了一阵真机，我在 [ADR 0078](../adr/0078-one-knowledge-surface.md) 里把向量知识包整个删掉了，只留一套主存，再把检索和个人记忆拆到各自该待的位置。

![CrewDesk LLM Wiki 与 RAG 记忆架构对比：纯 RAG 查询时拼凑 vs. Git Wiki 写入时编译，并叠加统一召回与混合索引](../screenshots/llm-wiki-vs-rag-memory-zh.svg)

## 一、差别不在工具，而在推理发生在哪一步

讨论「LLM Wiki 和 RAG 怎么选」，常会滑向工具对比，比如 Markdown 对向量库、Obsidian 对 Mem0。这看偏了。三者的根本分歧其实只有一个：系统在哪一步花模型推理成本，把零碎材料整理成可用结论？

| 维度 | 纯 RAG | Agent Memory | LLM Wiki |
|---|---|---|---|
| **回答的问题** | 文档里写了什么 | 用户说过什么 | 这个主题已知什么 |
| **推理时机** | **查询时**（每次临时重算） | **分两步**（写入抽事实，查询取回） | **写入时**（一次整理，反复复用） |
| **是否留状态** | 默认无状态 | 按用户持久化 | 领域知识持续累积 |
| **主要短板** | 切块丢结构，旧切片压新结论 | 懂用户，不懂领域文档 | 写入出错会扩散，需持续维护 |
| **适用规模** | 万级到百万级原始文档 | 单用户偏好与历史 | 约 `10 ~ 1,000` 页主题笔记 |

纯 RAG 本身只是检索索引。拿它当长期知识库用，只要事实会随时间变化（比如接口鉴权改版、本周排障推翻上周假设、小说第 7 章改了人物动机），就会碰到四个麻烦：

1. **旧结论压过新结论。** 三个月前的旧文档余弦相似度 `0.84`，刚定下的新方案相似度 `0.81`。向量库不认新旧替代，只认分数高低。
2. **查不到出处。** 零散切片既没有结构化的 `sources[]`，也没有 `supersedes[]` 替代链和 `git blame`。出了偏差，分不清是线上定论、随口猜测，还是模型编的。
3. **人没法改。** 面对一堆浮点向量，开发者看不了 `git diff`，也没法花两秒钟手动修掉写错的一行。
4. **间接注入风险。** 做 [ADR 0064](../adr/0064-memory-cross-process.md) 和 [ADR 0065](../adr/0065-memory-producer.md) 真机验证时，我撞上一条很现实的安全边界：如果后端自动把 Agent 可写的工作区文件（`.oma/memory/learned.md`）同步进产品召回库，仓库里一段不可信文本或 Worker 随手写的笔记，就能悄悄影响前台 PA 往后的派单。

## 二、为什么删掉向量知识包（ADR 0078）

2026 年 11 月前，CrewDesk 里同时存着两套知识方案：

- **知识包（ADR 0022）**：带安装流程（`source_url`、`version_ref`），按 Agent 逐个挂载，启动前在工作区建符号链接，并配了向量检索。
- **Git 共享 Wiki（ADR 0074 S3）**：由前台 PA 维护的 Markdown 仓库，带 `raw/` 证据引用与 `wiki_*` 工具。

用下来很快看出问题：知识包几乎没人维护，库里从头到尾只有 **2 条内置包**；而且按 Agent 挂载以后，一份资料能不能用，取决于配置挂没挂上，不取决于任务需不需要。人问「知识放哪」，系统给了两个去处。

我在 [ADR 0078《知识只有一个面》](../adr/0078-one-knowledge-surface.md) 里把 `knowledge_pack` 整块撤掉了：删表（迁移 `0068`）、删路由、删 MCP 服务，也删了 `/team/knowledge` 页面。之后知识只进 Wiki；导入外部资料就写成带 `sources:` 的页面，不再另起炉灶。

向量引擎（`@chengchenccc/embedding` 和 `features/embedding-client.ts`）留了下来。ADR 0078 里记着一条边界：眼下几十到几百页的规模，靠 `index.md` 和全文词法检索已经够用；等 Wiki 大到真需要语义检索，直接把向量索引加在 Wiki 上面，不再建第二套库。

## 三、把 LLM Wiki 落进生产，要补哪几块

[Vishal Mysore 那篇文章](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)说得很实在：Karpathy 的 Gist 只是想法，不是工程规范。直接照搬上线，马上会遇到两个麻烦：

1. **写入出错会扩散。** RAG 每次查原文，答错只影响那一轮；Wiki 把模型提炼过的结论写进了页面，一旦提炼偏了，后面的回答都会跟着错。
2. **缺上下文视角。** 静态页面只记录领域事实，不知道此刻发问的人是谁，也不知道手头正在推进哪件事。

CrewDesk 在 `apps/backend/src/features/wiki/` 里用代码约束补这两个口子，不指望提示词自觉：

### 1. 一个 Git 仓库里的三层目录（`<dataDir>/wiki`）

```text
wiki/
  schema.md               # 写作约定：人与 Agent 共读同一套规则
  index.md                # 每次写入自动重建的目录（禁止手改）
  log.md                  # 只追加审计日志：## [时间] 动作 | 路径 — 作者
  raw/
    conversations/        # 只存账本 seq 区间指针（不复制聊天原文）
    files/                # 人类提供的原始材料，原样保存
  personal/<agentId>/     # 私人分区：仅该 Agent 可写（含 remember 写入的 memories.md）
  projects/               # 项目架构、约定与常见坑点
  decisions/              # 已定决策与 supersedes[] 替代链
  concepts/               # 领域概念与系统不变量
  lessons/                # 故障根因与复盘记录
```

有两个容易忽略的细节：
- `raw/conversations/` **按引用存对话区间**（`conversation: <id>`、`range: <from>-<to>`），不把聊天记录拷贝进 Wiki。账本是唯一原文，副本迟早失真。
- 每页必须带 YAML Frontmatter：`title`、`maintainedBy`、`status`（`draft | confirmed | superseded`）、`updated`、`sources[]`、`supersedes[]`。旧结论过期时，标成 `superseded` 并挂上 `supersedes[]`，保留替代关系，既不直接删页，也不留两条旧新说法各执一词。

### 2. CAS 乐观锁加 Git 提交：不覆盖人工修改

每页的版本号取整文件内容的 `sha256(fileText).slice(0, 16)`。写入走「按页串行队列 + `.tmp-<pid>` 原子重命名 + 署名 `git commit`」。

Agent 调 `wiki_patch` 时必须带上读到的 `expected_revision`。要是期间有人在 Git 里改过这一页，或者另一个 PA 抢先落了盘，后端直接返回 `{ ok: false, reason: "conflict", current }`，让写入方重读后再合并。patch 不改原归属者 `maintainedBy`，`sources[]` 与 `supersedes[]` 默认做并集合并，防止误删原有出处。

### 3. 防错误扩散：写入即检 + 凌晨 04:00 定时巡检

指望月底大扫除的 Wiki 迟早失修。隔两周才查出某条结论没写来源，当初写它的人早就忘了前因后果。CrewDesk 把同一套检查逻辑（`findingsFor`）放在两处：

1. **写入时内联返回**：`wiki_create` 与 `wiki_patch` 返回时附带当前页的 `findings`（`unsourced` 无来源、`orphan` 孤儿页、`missing-supersedes-target` 悬空替代目标）。写入者趁上下文还在，当场就能补齐出处。
2. **凌晨 04:00 定时巡检（`workflows/wiki-lint.workflow.json`）**：每天 `0 4 * * *` 跑一次维护节点，补孤儿页双向链接（`[[Title]]` 与 `](path)` 共用同一张关系图），标出可疑条目。这条流程不设人工审批，不往注意力收件箱塞消息。

### 4. 权限边界写在代码里：Wiki 只供参考，不管权限

- **HTTP 接口只读**（`/api/wiki/{pages,page,query,backlinks,graph,lint}`）。Agent 写 Wiki 只能走 6 个受控工具（`wiki_read`、`wiki_query`、`wiki_create`、`wiki_patch`、`wiki_lint`、`wiki_source_add`），前台 PA 依然没有 `bash` 和任意文件写权限。
- **`personal/<agentId>/` 两道隔离**：写入时校验 `segments[1] === agentId`；派单召回 `wikiRecall` 固定传 `excludeSections: ["personal"]`，私人记录不会顺着 Brief 带给 Worker。
- **不充当控制面**：Wiki 里写「允许直接合并主干」，不会多出任何权限。工具白名单、沙箱策略和审批规则都在 Wiki 之外。

![CrewDesk Git Wiki 界面：按 Projects / Decisions / Concepts / Lessons 分区展示编译知识、引用关系与夜间 wiki lint 维护流](../screenshots/wiki.png)

## 四、Agent Memory 和混合检索放在哪

删掉向量知识包，不等于不要个人记忆和向量检索，而是把三层职责分开：

### 1. 个人长期记忆收进 `personal/<agentId>/memories.md`（ADR 0065）

个人记忆不再另建旁路黑盒库：
- 产品工具 `remember` **只放行 `run.authorization === "user"` 的回合**。定时任务、环境规则、Worker 子回合在代码层一律拒写，堵住间接注入持久化记忆的口子。
- 经人明确要求记住的事实，去重后经 3 次 CAS 重试，按 `- [YYYY-MM-DD] <事实>` 追加进 `personal/<agentId>/memories.md`，并记下 `conversation:<id>` 出处。人随时能读能改，也能 `git revert`。

### 2. 统一召回（ADR 0058）与前台 PA 补齐上下文视角

静态 Wiki 不知道提问者当下在干什么，CrewDesk 由前台 PA 配上统一召回（`features/recall/`）来补这一环：

1. **线索门控（`recall/cues.ts`）**：代码先扫描 **23 条中英文回指线索**（如 `刚才`、`上次`、`那个`、`earlier`、`#123`、`seq:N`、文件路径）。如果这句话本身信息完整，根本不查库，免得每轮往上下文里带进一堆无关片段。
2. **统一扇出，明确返回 `{ hits, searched, skipped }`**：一次调用覆盖 `qa`、`history`、`memory`、`requirement`（选人时再查 `capability`），查不到的源如实写进 `skipped`。提示词里分清三种状态：「没查（无线索）」「查不到（已跳过）」「查了没中」。
3. **只作线索，不作指令（`renderRecallBlock`）**：每条命中标明日期、来源和匹配方式（如 `vec 0.83 · fts`），并注明旧记录可能过期，以用户最新原话为准；后端也绝不拿召回结果替模型自动填派单字段。

### 3. 混合向量与全文检索（`@chengchenccc/embedding`）

混合检索引擎留在 `packages/embedding/src/vector-recall.ts`，供独立模式 `oma` CLI 的本地工作区记忆（`<workspace>/.oma/memory/memory.db`）使用，后端经 `createMemoryRecall` 只读访问（[ADR 0064](../adr/0064-memory-cross-process.md)）：
- **双路 RRF 融合（`K = 60`）**：归一化向量余弦相似度加 SQLite FTS5 / LIKE 关键词检索；没配 Embedding 模型时自动退回纯关键词，不报错。
- **真实性与时间衰减**：按可信度加权（`stated / true = 1.0`、`unknown = 0.8`、`inferred = 0.7`、`false = 0`），叠加 **72 小时半衰期衰减**，避免半年前的过期片段盖过眼下正在排查的线索。

## 五、同一个问题，三种方案的差别

拿一个真实的工程问题（或者我在 [《用 CrewDesk 写长篇小说实战》](../writing-a-novel-with-crewdesk/) 里维护的 10 章《气泡常量》设定集）对照看看：

> *「等等，上次为什么关掉了 `learned.md` 自动同步进后端召回？这会影响新接入的 Payments Worker 吗？」*

- **纯 RAG** 捞出两段相似度最高的切片，其中一段甚至是 ADR 0064 还没发现 D7 缺口前的旧草稿。答出来看似完整，却漏掉了 ADR 0065 推翻旧方案的结论。
- **独立 Agent Memory** 记住了「用户很在意工具安全边界」，语气贴合偏好，但对 ADR 0065 的改动、`personal/<id>/memories.md` 和 Payments Worker 的隔离规则一无所知。
- **CrewDesk（Git Wiki + 用户授权记忆 + 线索门控统一召回）**：
  1. `extractCues()` 识别出「上次」，扇出查历史账本、问答与活跃 `Requirement`；
  2. PA 先调 `wiki_query`（零向量开销）查 `decisions/` 与 `lessons/`，读到 `confirmed` 页面、沿 `sources:` 核对原始对话区间，再顺着 `[[双链]]` 看 Payments 项目页；
  3. 结合 `personal/<id>/memories.md` 给出带出处的回答；随后派单给 Payments Worker 时，`wikiRecall` 自动附带最多 3 条 `wiki:<path>` 公共引用（代码层剔除 `personal/`），Worker 第一回合就能直接读到最新结论。

## 六、什么场景还是该优先用 RAG

选型看数据形态和规模，不必把一种方案套在所有场景上：

| 场景 | 首选方案 | 原因 |
|---|---|---|
| **架构决策、代码库坑点、故障复盘、小说设定集（`10 ~ 1,000` 页）** | **Git 驱动 LLM Wiki** | 结论会随时间演化，需要写入时整理、`supersedes` 替代链、CAS 保护和 `git diff` 审查。 |
| **用户偏好与明确交代的长期规则** | **Wiki 内的用户授权记忆页（`personal/<id>/memories.md`）** | 可读可改，防间接注入持久化，省掉一套旁路数据库同步。 |
| **十万级工单、原始日志、海量 PDF 与法规库** | **混合 RAG（BM25 + 向量 + Rerank）** | 语料太大、变动太快，逐篇预编译不划算，查询时检索更实际。 |
| **长到 `1,000+` 页的大型 LLM Wiki** | **Git Wiki 存真相 + 混合向量/BM25 作索引** | Markdown 仍为唯一主存，只在 `index.md` 难以快速扫完时，把 `@chengchenccc/embedding` 作为可重建索引叠上去。 |

先把会演化的事实整理进 Git Wiki，规模真到了再往上面加检索索引。顺序反过来，最后多半只剩一堆越积越乱、谁也不敢信也没法改的向量切片。

## 延伸阅读

- **产品文档：** [Git 驱动共享 Wiki 指南](../../docs/zh/wiki/) · [知识、统一召回与定时架构](../architecture/proactive-and-knowledge.md)
- **核心 ADR：** [ADR 0078（知识只有一个面）](../adr/0078-one-knowledge-surface.md) · [ADR 0074（超级助理与 Wiki）](../adr/0074-super-assistant-model.md) · [ADR 0058（统一召回入口）](../adr/0058-unified-recall.md) · [ADR 0065（只由人授权的 remember）](../adr/0065-memory-producer.md)
- **CrewDesk 工程博客系列：**
  - [Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上](../workflow-vs-super-agent/)
  - [告别「演示级」Agent 评测：真实执行引擎、三层评分器、pass^k 与 Auto-Tune 闭环](../agent-evals-and-auto-tune/)
  - [用 CrewDesk 写长篇小说实战：活体 Git Wiki 设定集、二号审校门与可控返工工作流](../writing-a-novel-with-crewdesk/)
  - [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/)
