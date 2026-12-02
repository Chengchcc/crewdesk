---
title: RAG、Agent Memory 还是 LLM Wiki？为什么 CrewDesk 删掉了向量知识包，把真相编译进 Git Wiki
description: RAG、Agent Memory 与 LLM Wiki 并不是同一维度上的竞品，它们的本质分歧在于「推理发生在什么时候」。这篇结合 CrewDesk 删掉向量知识包（ADR 0078）、把长期记忆收口进 Git Wiki（ADR 0065/0074）、同时保留线索门控统一召回与混合检索（ADR 0058）的真实踩坑，给出可直接落地的分层架构。
date: 2026-12-02
tags: LLM Wiki, RAG, Agent Memory, 统一召回, ADR 0078, CrewDesk
image: screenshots/llm-wiki-vs-rag-memory-zh.svg
---

# RAG、Agent Memory 还是 LLM Wiki？为什么 CrewDesk 删掉了向量知识包，把真相编译进 Git Wiki

几乎每个做生产级 Agent 的团队，都会在上线一个月内走完同一条弯路：

1. 先搭一套 **RAG**。检索召回率看着挺漂亮，但回答永远像个临时翻了 5 段复印件的路人——字字有出处，拼起来却支离破碎，完全不知道上周刚推翻过旧方案。
2. 于是外挂一套 **Agent Memory**（对话抽事实 + 向量记忆库）。Agent 终于记住你偏好 Bun 而不是 Node 了，但面对跨越五次线上故障的架构权衡，或是一部写到第 10 章的长篇小说设定集，它依然无法做跨会话综合。
3. 接着看到 [Andrej Karpathy 的 LLM Wiki 思路稿](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)，或者像 [Vishal Mysore《RAG vs. Agent Memory vs. LLM Wiki》](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6) 这样清晰的三分对比——回过神来发现自己手里已经并存了**三套互不相通的知识与记忆系统**，维护成本直接拖垮迭代速度。

在 [CrewDesk](https://github.com/Chengchcc/crewdesk) 里，我们没有停留在纸面争论。我们**亲手把这三套都做进过生产**：带向量检索的知识包（[ADR 0022](../adr/0022-mcp-catalog-and-knowledge-packs.md)）、SQLite 向量 + FTS 混合记忆库（`packages/embedding`，[ADR 0064](../adr/0064-memory-cross-process.md)），以及 Git 驱动的 LLM Wiki（[ADR 0074](../adr/0074-super-assistant-model.md)）——跑完真机后，我们在 [ADR 0078](../adr/0078-one-knowledge-surface.md) 里**亲手删掉了一整套向量知识包**，把三者的职责彻底拆清。

![CrewDesk LLM Wiki 与 RAG 记忆架构对比：纯 RAG 查询时临时拼凑 vs. Git Wiki 写入时持续编译，并叠加统一召回与按需混合索引](../screenshots/llm-wiki-vs-rag-memory-zh.svg)

## 一、第一性原理：真正的分水岭是「推理发生在什么时候」

社区常把「LLM Wiki vs. RAG 记忆」讨论成工具选型（Markdown vs. 向量数据库、Obsidian vs. Mem0），这看偏了。三者最底层的架构分歧只有一个问题：**系统到底在哪个时刻付出大模型推理成本，把原始碎片提炼成结构化真相？**

| 维度 | 纯 RAG | Agent Memory | LLM Wiki |
|---|---|---|---|
| **回答的问题** | *「文档里怎么写的？」* | *「这个用户跟我说过什么？」* | *「关于这个主题我们已知什么？」* |
| **推理集中阶段** | **查询时**（每次提问都从原始切片重推） | **两阶段**（对话时抽事实，查询时取回） | **写入/编译时**（一次综合，反复复用） |
| **默认状态性** | 无状态（需要额外工程补状态） | 按用户持久有状态 | 领域知识持久复利演化 |
| **核心盲区** | 切块打碎结构；静默矛盾漂移 | 懂用户，但不懂领域文档 | **错误放大** + 持续知识工程成本 |
| **最佳规模区间** | 万级到百万级原始文档 | 单用户偏好与历史上下文 | 约 `10 ~ 1,000` 页精选主题知识 |

说得更直接一点：**纯 RAG 本质上是「检索索引算法」，却被很多人拿来当「知识存储架构」用。**

只要你的知识是会随时间演化的——比如接口鉴权策略改版、本周的故障根因推翻了上周的猜测、或者小说第 7 章调整了人物动机——把未整理的碎片直接切块塞进向量库，一定会撞上四个硬伤：

1. **静默矛盾漂移。** 三个月前的旧切片余弦相似度 `0.84`，今天刚拍板的新决策相似度 `0.81`。向量库不会告诉你谁替代了谁，旧结论悄悄压过新结论。
2. **出处与演进链断裂。** 孤立切片既没有结构化的 `sources[]`，也没有 `supersedes[]` 替代链和 `git blame`。模型和人都分辨不出这条检索结果是线上定论、头脑风暴，还是上次幻觉。
3. **黑盒不可审、不可改。** 工程师没法对着一堆浮点向量跑 `git diff` 检查 Agent 脑子里记了什么，更没法花两秒钟手动改掉其中写错的一句话。
4. **间接提示词注入的持久化陷阱。** 在 [ADR 0064](../adr/0064-memory-cross-process.md) 与 [ADR 0065](../adr/0065-memory-producer.md) 的真机验证中，我们踩到一条极其锋利的安全红线：如果允许后端自动把 Agent 可写的工作区文件（`.oma/memory/learned.md`）同步回灌进产品级召回库，那么仓库里的一段不可信文本或 Worker 笔记，就会在无人察觉的情况下永久污染前台 PA 的后续派单判断。

## 二、为什么我们亲手删掉了向量知识包（ADR 0078）

在 2026 年 11 月之前，CrewDesk 仓库里真的同时活着两套「知识」：

- **知识包（Knowledge Pack，ADR 0022）**：完整的安装流水线（`source_url` / `version_ref`）、按 Agent 挂载、运行前建符号链接，并且自带向量检索。
- **Git 驱动的共享 Wiki（ADR 0074 S3）**：PA 维护的 Git Markdown 知识树，带 `raw/` 证据引用与 `wiki_*` 受控工具。

真实使用下来的结果极其诚实：知识包几乎无人维护（库里自始至终只有 **2 条内置包**），而且「按 Agent 挂载」把「知识能不能被用」绑死了在配置上，而不是知识本身；同一个「知识在哪」的问题，产品里却给了两个答案。

于是我们在 [ADR 0078《知识只有一个面》](../adr/0078-one-knowledge-surface.md) 里把 `knowledge_pack` 连根拔起——删表（迁移 `0068`）、删路由、删 MCP 挂载、删 `/team/knowledge` 页面。**Wiki 成为产品唯一的知识面**：以后需要导入外部资料，就是把它写成带 `sources:` 声明的 Wiki 页面，绝不另立第二种知识实体。

但我们**没有**一刀切删掉向量引擎（`@chengchenccc/embedding` 与 `features/embedding-client.ts`）。ADR 0078 留了一句非常清醒的工程原则：

> *当前规模下，靠 `index.md` 与编译后的 Markdown 词法检索就够了；未来 Wiki 规模真正需要语义向量检索时，**直接把向量索引叠在 Wiki 上**，而不是复活第二套知识库。*

## 三、把 LLM Wiki 从「好点子」做成生产基础设施

正如 [Vishal Mysore 的文章](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6) 一针见血指出的，Karpathy 的 LLM Wiki Gist 只是一份「思路草稿」，不是工程规范。直接照搬草稿上线，立刻会暴露两个真实短板：

1. **错误放大与持续维护债**：RAG 每次查原文，答错只影响这一轮；而 LLM Wiki 把模型的解读提前编译进了页面，如果写入时读偏了，错误会顺着链接污染后面的每一次回答。
2. **「有图书馆，没有懂你的图书管理员」**：静态 Wiki 懂领域知识，却不知道此刻走进来的人是谁、正卡在哪个需求上。

CrewDesk 在 `apps/backend/src/features/wiki/` 里用**代码不变量**（而不是祈祷提示词听话）逐一堵死了这些缺口：

### 1. 一个 Git 仓库里的三层结构（`<dataDir>/wiki`）

```text
wiki/
  schema.md               # 活体运营约定：人与 Agent 共读同一套规则
  index.md                # 每次写入自动重建的目录（禁止手改）
  log.md                  # 只追加审计日志：## [时间] 动作 | 路径 — 作者
  raw/
    conversations/        # 只存账本 seq 区间指针（绝不复制聊天原文）
    files/                # 人类提供的原始材料，原样落盘
  personal/<agentId>/     # 私人分区：仅该 Agent 可写（含 remember 写入的 memories.md）
  projects/               # 项目架构、约定与历史坑点
  decisions/              # 拍板结论 + supersedes[] 替代链
  concepts/               # 领域概念与系统不变量
  lessons/                # 故障根因与复盘教训
```

这里有两个反直觉但关键的工程细节：
- `raw/conversations/` **按引用存对话区间**（`conversation: <id>`、`range: <from>-<to>`），绝不把聊天记录复制一份塞进 Wiki——因为原账本是唯一事实，副本迟早漂移。
- 每页强制携带结构化 YAML Frontmatter：`title`、`maintainedBy`、`status`（`draft | confirmed | superseded`）、`updated`、`sources[]`、`supersedes[]`。旧结论被推翻时，不是删库跑路，也不是留两条向量互殴，而是标为 `superseded` 并挂上明确的替代链。

### 2. CAS 乐观锁 + Git 留痕：绝不静默覆盖人工编辑

每页的版本令牌是整文件内容的 `sha256(fileText).slice(0, 16)`。所有写入都经过「按页串行队列 + `.tmp-<pid>` 原子重命名 + 署名 `git commit`」。

Agent 调用 `wiki_patch` 时必须带上它读到的 `expected_revision`。只要期间人类在 Git 里手改过这一页，或者另一个 PA 并发先落了盘，后端直接返回 `{ ok: false, reason: "conflict", current }` 拒绝覆盖，逼着写入方重读并合并。而且 patch 永不翻转原归属者 `maintainedBy`，`sources[]` 与 `supersedes[]` 默认做并集合并，防止误删原有出处。

### 3. 遏制错误放大：写入即检 + 凌晨 04:00 无人巡检

指望月底大扫除的 Wiki 一定会腐烂——等两周后再查出无来源断言，当初写它的人早已忘了上下文。CrewDesk 把同一套检查谓词（`findingsFor`）挂在**两道关卡**上：

1. **写入时内联返回（Inline Lint）**：`wiki_create` / `wiki_patch` 的返回值里直接附带当前页的 `findings`（`unsourced` 无来源、`orphan` 孤儿页、`missing-supersedes-target` 悬空替代目标），写入者在**上下文最热的同一轮**就能顺手补齐出处——「没有来源的断言就是谣言」。
2. **凌晨 04:00 定时巡检（`workflows/wiki-lint.workflow.json`）**：每天 `0 4 * * *` 跑一次无人工门的 Agent 维护节点，自动补齐孤儿页双链（`[[Title]]` 与 `](path)` 统一解析到同一张关系图），标记过时条目——**绝不进人类注意力收件箱**，维护不该打扰人。

### 4. 代码级权限边界：Wiki 是知识输入，绝不是控制平面

- **HTTP 接口严格只读**（`/api/wiki/{pages,page,query,backlinks,graph,lint}`）。Agent 只能通过 6 个受控 Product Tools（`wiki_read`、`wiki_query`、`wiki_create`、`wiki_patch`、`wiki_lint`、`wiki_source_add`）改写 Wiki，前台 PA 依然零 `bash`、零任意文件写入权。
- **`personal/<agentId>/` 双重硬隔离**：写入层校验 `segments[1] === agentId`；派单召回层（`wikiRecall`）硬编码传入 `excludeSections: ["personal"]`，私人记忆永远不会顺着 Brief 泄露给 Worker。
- **绝不越权当控制面**：你在 Wiki 页面里写一句「允许直接 merge 到主干」，不会授予任何权限。工具白名单、沙箱策略和审批规则全部活在 Wiki 之外。

![CrewDesk Git Wiki 界面实拍：按 Projects / Decisions / Concepts / Lessons 分区展示编译知识、引用关系与夜间 wiki lint 维护流](../screenshots/wiki.png)

## 四、那 Agent Memory 和混合 RAG 在 CrewDesk 里放哪了？

删掉向量知识包，不代表否认「用户记忆」和「向量检索」的价值——而是让它们各归其位，不再互相抢地盘：

### 1. Agent Memory 收口进 `personal/<agentId>/memories.md`（ADR 0065）

在 CrewDesk 里，个人长期记忆不再是一个神秘的旁路黑盒库：
- 产品工具 `remember` **仅允许 `run.authorization === "user"` 的回合调用**——定时任务、环境规则、Worker 子回合一律在代码层拒写，彻底堵死间接注入持久化记忆的路径。
- 经人类明确授权记住的事实，经过去重与 3 次 CAS 重试，直接以 `- [YYYY-MM-DD] <事实>` 追加到 Git Wiki 里的 `personal/<agentId>/memories.md`（并标注 `conversation:<id>` 出处）。随时可看、可改、可 `git revert`。

### 2. 统一召回（ADR 0058）+ PA 充当「懂你的图书管理员」

前文提到静态 Wiki 缺一个「知道你为什么进门」的图书管理员。在 CrewDesk 里，**PA + 统一召回（`features/recall/`）** 就是这位管理员：

1. **线索门控触发（`recall/cues.ts`）**：代码先扫描 **23 条中英文回指线索**（如 `刚才`、`上次`、`那个`、`earlier`、`#123`、`seq:N`、文件路径）。如果用户说的是完整独立的新需求，根本不触发数据库召回——杜绝传统 RAG 每轮往上下文硬塞无关切片的噪音污染。
2. **统一扇出，诚实汇报 `{ hits, searched, skipped }`**：一次调用同时扇出 `qa`、`history`、`memory`、`requirement`（以及选人时的 `capability`），**绝不静默吞掉查不到的源**。系统在提示词里明确区分「没查（无线索）」「查不到（已跳过）」「查了没中」三种状态。
3. **带日期的线索，绝不当指令（`renderRecallBlock`）**：每条命中强制附带 `[source ref, YYYY-MM-DD]` 与命中原因（如 `vec 0.83 · fts`），并写明纪律：「历史回忆可能过期，以人类最新原话为准」；召回内容只能作为线索提示模型，**绝不允许后端替模型自动填派单槽位**。

### 3. 混合向量 + FTS 检索引擎（`@chengchenccc/embedding`）

经典的混合检索依然在 CrewDesk 仓库里稳稳运转——在 `packages/embedding/src/vector-recall.ts`，支撑独立模式 `oma` CLI 的本地工作区记忆（`<workspace>/.oma/memory/memory.db`），后端通过 `createMemoryRecall` 严格只读访问（[ADR 0064](../adr/0064-memory-cross-process.md)）：
- **双路 RRF 倒数排名融合（`K = 60`）**：归一化向量余弦相似度 + SQLite FTS5 / LIKE 关键词检索（没配 Embedding 模型时自动优雅降级为纯关键词，永不报错卡死）。
- **记忆卫生加权**：乘上真实性权重（`stated / true = 1.0`、`unknown = 0.8`、`inferred = 0.7`、`false = 0`）与 **72 小时半衰期时间衰减**，避免半年前的过期片段抢占当下排障焦点。

## 五、同一个问题，三套架构各自怎么答？

拿一个真实工程问题（或者我们在 [《用 CrewDesk 写长篇小说实战》](../writing-a-novel-with-crewdesk/) 里维护的 10 章《气泡常量》设定集）来做直观对照：

> *「等等，我们上次为什么关掉了 `learned.md` 自动同步进后端召回？这会影响新接入的 Payments Worker 吗？」*

- **纯 RAG** 捞出两段相似度最高的文档切片，其中一段甚至是 ADR 0064 还没发现 D7 缺口前的旧方案草稿。拼出来的回答头头是道，却漏掉了 ADR 0065 已经推翻它的事实。
- **独立 Agent Memory** 记住了「用户非常看重工具安全边界」——语气很贴心，但对 ADR 0065 的具体路径、`personal/<id>/memories.md` 和 Payments Worker 的工作区隔离一无所知。
- **CrewDesk（Git Wiki + 人类授权个人记忆 + 线索门控统一召回）**：
  1. `extractCues()` 命中「上次」回指线索，扇出查历史账本、问答与活跃 `Requirement`；
  2. PA 先走 `wiki_query`（0 向量开销）查已编译的 `decisions/` 与 `lessons/`，读到 `confirmed` 页面、沿 `sources:` 核对原始对话区间，并顺着 `[[双链]]` 看 Payments 项目页；
  3. 结合你的 `personal/<id>/memories.md` 给出有理有据的综合结论；如果随后要派单给 Payments Worker，`wikiRecall` 自动附带最多 3 条 `wiki:<path>` 公共引用（代码层剔除 `personal/`），让 Worker 第一回合就站在编译好的团队真相上开工。

## 六、坦诚划界：什么时候依然该优先用 RAG？

LLM Wiki 不是银弹。工程上最值钱的不是站队，而是看清数据形态与规模拐点：

| 场景 | 首选主架构 | 原因 |
|---|---|---|
| **团队架构决策、代码库坑点、事故复盘、长篇小说设定集（`10 ~ 1,000` 页）** | **Git 驱动 LLM Wiki** | 演化中的真相需要写入时综合、`supersedes` 替代链、CAS 并发保护与人类 `git diff` 可审计性。 |
| **用户偏好与明确交代的长期规则** | **Wiki 内的用户授权记忆页（`personal/<id>/memories.md`）** | 可查可改、防间接注入持久化，省掉一整套旁路数据库同步。 |
| **十万级工单、原始日志、海量 PDF / 法规库** | **混合 RAG（BM25 + 向量 + Rerank）** | 语料太大、更新太快，无法用 LLM 逐篇预编译，查询时检索是唯一经济解。 |
| **成长到 `1,000+` 页的大型 LLM Wiki** | **Git Wiki 做真相层 + 混合向量/BM25 叠作索引层** | 保持 Git Markdown 为唯一编译真相，只在 `index.md` 超过快速扫描上限时，把 `@chengchenccc/embedding` 作为可重建索引叠在上面。 |

归根结底：**先把真相编译进人机共治的 Git Wiki，再在规模真正需要时给它套上检索索引。** 顺序一旦反过来，你得到的只会是一座越来越吵、谁也不敢信、谁也改不动的向量黑盒。

## 延伸阅读

- **产品文档：** [Git 驱动共享 Wiki 指南](../../docs/zh/wiki/) · [知识、统一召回与定时架构](../architecture/proactive-and-knowledge.md)
- **核心 ADR：** [ADR 0078（知识只有一个面）](../adr/0078-one-knowledge-surface.md) · [ADR 0074（超级助理与 Wiki）](../adr/0074-super-assistant-model.md) · [ADR 0058（统一召回入口）](../adr/0058-unified-recall.md) · [ADR 0065（只由人授权的 remember）](../adr/0065-memory-producer.md)
- **CrewDesk 工程博客系列：**
  - [Workflow 还是 Super Agent？Loop Engineering 的两种形态，装在同一棵会话树上](../workflow-vs-super-agent/)
  - [告别「演示级」Agent 评测：真实执行引擎、三层评分器、pass^k 与 Auto-Tune 闭环](../agent-evals-and-auto-tune/)
  - [用 CrewDesk 写长篇小说实战：活体 Git Wiki 设定集、二号审校门与可控返工工作流](../writing-a-novel-with-crewdesk/)
  - [从 DeepSeek SuperAgent 原型出发：聊聊 CrewDesk 的「注意力管理」与系统架构](../super-agent-attention-firewall/)
