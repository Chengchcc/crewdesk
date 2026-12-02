---
title: 做 Agent 长期记忆踩完一圈坑后，我为什么把向量知识库换成了 Git Wiki
description: RAG、Agent Memory 和 LLM Wiki 怎么选？复盘我在自研 Agent 项目里同时做过这三套方案后的真实踩坑、提示词注入边界、CAS 乐观锁与 RRF 混合检索实现，以及 LLM Wiki 在语境保留、使用中纠错和召回边界上还没解决的问题。
date: 2026-12-02
tags: LLM Wiki, RAG, Agent Memory, 知识管理, 混合检索
image: screenshots/llm-wiki-vs-rag-memory-zh.svg
---

# 做 Agent 长期记忆踩完一圈坑后，我为什么把向量知识库换成了 Git Wiki

去年开始写自己的多 Agent 工具 [CrewDesk](https://github.com/Chengchcc/crewdesk) 时，我和大多数人一样，第一时间给它接了向量知识库。

跑了两个月，出现了一个很反直觉的现象：代码里那套带 Embedding、支持按 Agent 挂载的「知识包」模块，自始至终只躺着 2 条内置测试数据，没人维护；而我自己平时记架构决定、故障复盘和项目约定，最后全手写进了 Git 仓库里的 Markdown 文件。

更麻烦的是另一件事。后来我又给 Agent 接了本地 SQLite 向量记忆库，想让它跨会话记住偏好。结果真机联调第一天就撞上两件事：先是「写进去了却永远搜不到」，顺藤摸瓜查完代码，又发现如果把 Agent 工作区里的记忆文件自动同步回服务端召回，会直接开出一个持久化的提示词注入漏洞。

转折点是我后来听了一场关于「如何让评审 Agent 的知识库在使用中持续完善」的讲座，借着那场讨论第一次系统了解到 **LLM Wiki** 的思路，之后又对照读了 Karpathy 的笔记，才下决心删掉向量知识包，把这套想法落成了 Git Wiki。

这篇笔记记录我把 **RAG、Agent Memory、LLM Wiki** 三套方案都写进代码并真机跑过之后的复盘，也把那场讲座后半段让我反复琢磨、至今还没完全解决的几个知识管理问题一并摊开。就算你不用我的项目，下面这套数据结构、CAS 防冲突写法、线索门控正则和 RRF 降级检索代码，也可以直接搬进自己的 Agent 系统。

![LLM Wiki 与 RAG 记忆架构对比：纯 RAG 查询时临时拼凑，Git Wiki 写入时编译，并在需要时叠加线索门控与混合检索](../screenshots/llm-wiki-vs-rag-memory-zh.svg)

## 一、先分清一件事：三者不必对立，差在「推理发生在哪一步」

讨论「LLM Wiki 还是 RAG」时，很多人会直接比工具，比如 Markdown 对比向量数据库，Obsidian 对比 Mem0。其实 Wiki 和 RAG 本来就不对立，Wiki 同样可以是模型引用外部知识的一种方式。真正拉开差距的问题只有一个：**大模型在哪个环节花算力，把零散信息整理成结论？**

结合 [Andrej Karpathy 的 LLM Wiki 思路稿](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) 与 [Vishal Mysore 的三方对比](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)，可以把三类方案拆成这张表：

| 对比项 | 纯 RAG | Agent Memory | LLM Wiki |
|---|---|---|---|
| 回答的问题 | 文档里写了什么 | 这个用户说过什么 | 关于这个主题已知什么 |
| 推理时机 | 查询时（每次临时拼答案） | 写入抽事实，查询再取回 | 写入时（整理一次，反复复用） |
| 默认状态 | 无状态 | 按用户持久化 | 领域知识持续累积 |
| 常见短板 | 切块丢语境，旧切片易压过新结论 | 懂用户，不懂领域文档 | 写入出错会扩散，需持续纠错与维护 |
| 适用规模 | 万级到百万级原始文档 | 单用户偏好与历史 | 约 10 到 1,000 页主题知识 |

用纯 RAG 当长期知识库，只要业务事实会随时间更新，很快会撞上三个具体问题：

1. **新旧结论打架。** 三个月前的旧文档余弦相似度 `0.84`，今天刚改的新方案相似度 `0.81`。向量库看不出谁替代了谁，只按分数排序。
2. **查不到来路。** 512 Token 的孤立切片通常不带出处和版本历史，出了偏差，人分不清这是线上定论、随口猜测，还是上次模型编的。
3. **人没法直接修。** 面对一堆浮点向量，开发者既看不了 `git diff`，也没法花两秒钟改掉写错的一句话。

## 二、两次真机踩坑：为什么删掉向量知识包，还关掉了自动同步

道理听起来都懂，真正让我下决心重构的，是真机上踩到的两个具体坑。

### 坑 1：向量知识包没人维护

早期我写了一整套独立的知识包机制：支持填 `source_url` 安装、按 Agent 逐个挂载、运行前建符号链接，并配了向量检索。

上线后才发现设计反了。知识一旦按 Agent 挂载，「这份资料能不能用」就取决于配置挂没挂上，而不是当前任务需不需要。更现实的是，导入和更新成本太高，最后库里一直只有 2 个内置包。后来我干脆把整张 `knowledge_pack` 表、接口和前端页面全删了，只留一个落在 Git 里的 Markdown Wiki 目录。

### 坑 2：真机 `remember` 召回为 0，暴露出提示词注入面

第二个坑更有意思。我原本在本地 CLI 模式（`oma`）里做过 SQLite 向量记忆库 `.oma/memory/memory.db`，打算让服务端在派发任务前以**只读方式**去读它。单元测试全绿，结果一上真机，让 Agent 记住一条排查结论，它的回复让我愣住了：

> 没记成。这个会话没有 `learn` 工具，我只好把原话写进了 `.oma/memory/learned.md`。

下一轮我再问它还记不记得刚才的事，后端日志打印出来的召回结果直接是 `0`：

```text
turn 1  recall hits=0 block=0   searched=history:0
turn 2  recall hits=0 block=0   searched=memory:0,qa:0,history:0
```

翻源码才明白原因：把 `learned.md` 同步进 `memory.db` 的 `backfillLearnedLessons` 函数，只在本地单机 CLI 模式下开启，服务端路径刻意没开。

顺着这条线一想，我马上意识到不能图省事把它打开。`learned.md` 在 Agent 的工作区里，Worker 执行任务时随时能写工作区文件。如果服务端无条件把工作区文件同步进高层路由的召回库，代码库里一段恶意注释，或者子任务写偏的一行笔记，就能悄悄变成长期记忆，持续影响后续的意图判断和派单。

最后的改法很克制：

1. 新增受控工具 `remember`，在服务端代码里校验 `run.authorization === "user"`。只有人直接发话的那一轮允许写入；定时任务、后台规则和子 Worker 一律拒写。
2. 记忆不再塞进黑盒向量库，而是以 `- [YYYY-MM-DD] <事实>` 的格式，直接写进 Git Wiki 里的 `personal/<agentId>/memories.md`。人随时能打开看，写错了直接编辑或 `git revert`。

## 三、自己搭一个可用的 LLM Wiki，核心代码就三块

Karpathy 的原稿只给了方向，真写进多 Agent 系统里会立刻冒出三个工程问题：**怎么保留出处与语境、并发写怎么不覆盖人工修改、写入出错怎么尽早拦住。**

我在 `apps/backend/src/features/wiki/` 里没引入任何数据库或图引擎，就用纯文件系统加本地 Git，核心逻辑拆开看其实只有三块。

### 1. 文件格式：保留出处、替代链，以及完整的适用语境

很多团队做知识沉淀，习惯把文档拆成「实体—属性—关系」的干瘪三元组，或者只抽一句脱离背景的短句。这在技术与合规评审里很危险：**同一个概念，在不同业务区域或运行模式下，含义和规则往往不一样。** 模型知道一个词的通用定义，不代表它知道当前任务该用哪套解释。

判断一条「原子知识」够不够原子，标准不是字数短，而是**删掉其中任何一个限定条件后，意思会不会变**。比如「某类业务数据在美国数据主权场景下允许部分豁免」：删掉「美国」，适用范围变了；删掉「数据主权场景」，前提变了；删掉「部分」，结论程度也变了。工程里也一样：「本地 CLI 模式下允许自动同步 `learned.md`，但服务端多 Agent 模式下禁止」必须连着前提一起记，拆丢任何一半都会误导后续任务。

因此，我把 Wiki 页面写成带结构化 Frontmatter 的普通 Markdown，既保留完整适用条件，也显式记录来源与替代链：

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
所有产品级长期记忆必须由 `authorization === "user"` 的回合通过 `remember` 写入
`personal/<agentId>/memories.md`，详见 [[PA 权限模型]]。
```

这里有两个小设计很省事：

- **原始资料只留指针，不改写也不拷贝全文。** `raw/conversations/` 里只记录 `conversation: <id>` 和 `range: 140-168`（对话账本序号区间），原文留在账本里，免得副本漂移；外部文档原样放进 `raw/files/`。
- **用 `supersedes` 显式替代旧结论。** 方案推翻时，把旧页 `status` 改成 `superseded`，新页挂上 `supersedes`。以后无论是人读还是 Agent 检索，一眼就知道哪份作废了，不会出现旧切片反超新结论的情况。

### 2. 防并发覆盖：按页队列 + `sha256` 乐观锁（CAS）

如果允许人通过 Git 手改 Wiki，同时允许 Agent 后台整理，直接 `writeFile` 迟早会把人的改动覆写掉。

做法不需要重锁，给每页文件内容算一个 16 位哈希当作版本令牌即可：

```ts
import { createHash } from "node:crypto";

export function revisionOfText(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}
```

写入时走「进程内按页串行队列 + CAS 校验 + 原子重命名 + `git commit`」。Agent 调用更新工具时必须带上它上次读到的 `expectedRevision`：

```ts
return withPageLock(input.path, async () => {
  const current = readPage(input.path);
  const currentRevision = current === null ? null : current.revision;

  // 版本不匹配直接拒写，并把最新页面返回给调用方重读合并
  if (input.expectedRevision !== currentRevision) {
    return { ok: false, reason: "conflict", current };
  }

  // sources 和 supersedes 只做并集合并，防止误删原有出处
  const sources = new Set([...(current?.frontmatter.sources ?? []), ...(input.sources ?? [])]);
  const supersedes = new Set([
    ...(current?.frontmatter.supersedes ?? []),
    ...(input.supersedes ?? []),
  ]);

  store.write(input.path, serializePage({ path: input.path, frontmatter, body }), {
    author: input.agentId,
    summary: `${current ? "wiki: update" : "wiki: create"} ${input.path}`,
  });

  appendLog(`${current ? "update" : "create"} | ${input.path}`, input.agentId);
  rebuildIndex(allPages());
  const written = readPage(input.path);
  return { ok: true, page: written, findings: findingsFor(written, allPages()) };
});
```

只要期间有人提交了手工修改，或者另一个并发任务抢先落盘，后写的那一方会收到 `conflict` 和最新正文，老老实实重读再合并。

另外，路径层顺手立两条硬约束，不靠提示词自觉：
- `personal/<agentId>/` 只允许对应 `agentId` 写入，且派单给 Worker 查公共 Wiki 时强制传 `excludeSections: ["personal"]`，私人记忆不会顺着任务上下文泄露。
- HTTP 接口全部只读，写入只走受控工具或本地 Git 提交；Wiki 里就算写「允许自动合并主干」，也不会多出任何执行权限。

![Git Wiki 界面：按 Projects、Decisions、Concepts、Lessons 分类浏览，并显示关联引用与夜间巡检状态](../screenshots/wiki.png)

### 3. 防结构腐烂：写入当场返回 `lint` 结果

LLM Wiki 一个明显的隐患，是模型写入时编造或漏掉出处，以后每次查询都会顺着错页继续错下去。

每周定时巡检其实治标不治本。隔了一周查出某页没写来源，当时写这页的上下文早没了，谁也补不回来。最省成本的做法，是把 `findingsFor` 检查直接塞进 `create` 和 `patch` 的返回值里：

```ts
function findingsFor(page: WikiPage, pages: readonly WikiPage[]): WikiLintFinding[] {
  const out: WikiLintFinding[] = [];
  if (page.frontmatter.sources.length === 0) {
    out.push({
      code: "unsourced",
      path: page.path,
      detail: "no sources: a claim nobody can trace is a rumour",
    });
  }
  const linked = pages.some(
    (other) =>
      other.path !== page.path &&
      findLinkAt(other.body, [page.path, page.frontmatter.title]) >= 0,
  );
  if (!linked) {
    out.push({
      code: "orphan",
      path: page.path,
      detail: "no page links here — index.md does not count",
    });
  }
  const existing = new Set(pages.map((p) => p.path));
  for (const target of page.frontmatter.supersedes) {
    if (!existing.has(target)) {
      out.push({
        code: "missing-supersedes-target",
        path: page.path,
        detail: `supersedes ${target}, which does not exist`,
      });
    }
  }
  return out;
}
```

写完页面立刻把 `unsourced`、`orphan` 和悬空的 `supersedes` 弹回给写入方，趁对话上下文还在，当场就能把出处和双链补齐。凌晨 4 点的定时 `wiki_lint` 巡检只用来兜底修补孤儿页，而且不发人工通知。

不过这里必须老实说一句：**`wiki_lint` 只能抓结构毛病（缺来源、没人链、替代目标丢了），抓不出这条知识在真实任务里到底好不好用。** 这点留到第五节细聊。

## 四、检索层怎么配合：什么时候查、怎么查、中文坑怎么绕

静态 Wiki 有个天然盲区：它知道领域事实，但不知道用户这一轮为什么发问。所以「编译存储」和「按需召回」要拆开做。

### 1. 用正则门控决定「要不要查」，别让模型自己猜

很多框架每一轮都无脑跑一次向量召回，塞 5 段毫不相干的历史进 System Prompt，反而稀释注意力。反过来，如果让 LLM 自己决定「要不要查记忆」，往往在它最该查的时候它根本意识不到自己漏了前提。

一个简单有效的折中，是用代码先扫一遍回指词和精确标识符（`apps/backend/src/features/recall/cues.ts`）：

```ts
const ZH_PRONOUN_CUES = [
  "这个", "那个", "那些", "这些", "它", "它们",
  "刚才", "上次", "上回", "之前", "前面", "上面", "说过", "提过", "还是",
];

// 英文必须加词边界 \b，否则 write / edit / commit / status 会误命中 "it" 或 "this"
const EN_PRONOUN_CUES = [
  { label: "this", re: /\bthis\b/i },
  { label: "that", re: /\bthat\b/i },
  { label: "it", re: /\bit\b/i },
  { label: "earlier", re: /\bearlier\b/i },
  { label: "last time", re: /\blast time\b/i },
];

const IDENTIFIERS = [
  /#[0-9]{1,6}\b/g,                                       // Issue / PR 号
  /\bseq:\d+\b/g,                                         // 账本序号
  /\b[\w./-]+\.(?:ts|tsx|js|json|md|yml|yaml|sql|py)\b/g, // 文件路径
  /\b[A-Z][A-Z0-9_]{3,}\b/g,                              // 常量与错误码
  /\bv?\d+\.\d+(?:\.\d+)?\b/g,                            // 版本号
];
```

这段英文正则的 `\b` 是实测补上的坑：如果不加词边界，用户随便说一句 `"commit the edit"`，`"commit"` 和 `"edit"` 里的 `"it"` 就会触发无意义的召回。

只要一句话既没有回指词、也没有标识符，就直接跳过检索，零开销。如果触发了召回，返回结构强制区分三件事：

```ts
{ hits, searched, skipped }
```

把结果拼进提示词时，明确区分「没查（无线索）」「查不到（在子进程里被跳过）」「查了没中」，并且每条命中都带上日期和出处，注明「历史记录可能过期，以用户最新原话为准」。这样模型既不会把三个月前的旧偏好当成死命令，也不会在查不到的时候瞎编。

### 2. 混合向量与关键词检索并没有废，只是退回到了索引层

在本地单机 CLI 的 `memory.db` 里，我依然保留着经典的混合检索（`packages/embedding/src/vector-recall.ts`）：一路跑归一化向量余弦相似度，一路跑关键词，然后用 **RRF（倒数排名融合，`K = 60`）** 合并，最后乘上可信度权重（`stated = 1.0`、`unknown = 0.8`、`inferred = 0.7`、`false = 0`）和 **72 小时半衰期衰减**。

写中文混合检索时踩过一个很经典的 SQLite 坑：FTS5 默认的 `unicode61` 分词器不会切中文，整句中文查 FTS5 经常返回 0 条。另外，如果用户搜 `"husky 钩子教训"` 这种中英混排词，整串 `LIKE` 也匹配不到正文。

我的解法很土但稳定：检测到查询含 CJK 字符时，直接切出连续中文段和 ASCII 词走内存扫描，同时把 Embedding Provider 设为可选。没配向量模型或 ONNX 加载失败时，自动退回纯关键词检索，不报错也不阻塞主流程：

```ts
let queryVec: number[] | null = null;
if (useVec && provider) {
  try {
    queryVec = await provider.embedQuery(query);
  } catch {
    // 向量模型不可用时自动退回，关键词一路照常返回
  }
}

// 两路各自排好名后，用 RRF (K = 60) 融合，不依赖两路分数的量纲一致
const addVoice = (ranking: Array<{ row: MemoryRow; score: number }>, voice: "vec" | "fts", weight: number) => {
  ranking.forEach((entry, idx) => {
    const contribution = (1 / (60 + idx + 1)) * weight;
    const existing = rrf.get(entry.row.id);
    if (existing) {
      existing.score += contribution;
      existing.hit.voiceScores[voice] = entry.score;
    } else {
      rrf.set(entry.row.id, { score: contribution, hit: buildHit(entry, voice) });
    }
  });
};
```

每条召回结果都会带上 `vec 0.83 · fts` 或 `fts` 这样的命中说明，排障时一眼就能看出这条记忆是语义捞上来的，还是字面匹配到的。

## 五、写完代码之后，LLM Wiki 还有三个没解决的问题

上面三块代码跑通后，日常开发已经比纯 RAG 顺手很多。但回头再对照当初带我入门的那场讲座后半段，有三个更深的问题一直悬在那里，并不是写几行代码就能一劳永逸的。

### 1. 知识质量要在使用中检验（meaning in use），光降写作成本救不了 Wiki

传统公司 Wiki 为什么总在半年后荒废？很多人以为是因为「写文档太累」，于是寄希望于让 LLM 自动写。但真正的原因往往是**写的人和用的人脱节**：写文档的人早就懂了，写完很少再看；真正在业务里踩坑、发现文档过时或条件不符的使用者，却没有顺手的路径把纠错送回知识库。

即便写作成本降到接近零，这种脱节也不会自己消失。而且，前文提到的定时 `wiki_lint` 只能查格式和引用，判不了语义适用性。讲座里的分享者曾试过让 Agent 带着目标反复自评、自学、改写知识页，结果模型根本判断不了「什么时候算够好了」，最后只能硬卡迭代轮数退出。

所以短期内，**知识库绕不开「带着任务目标边用边修」和「人的介入」**：
- 允许第一次整理时不全面，把暂时用不到但原文里有关联的背景留下来，之后从业务、工程、维护等不同任务视角反复补充融合；
- 在真实任务里用过之后，把经过确认的问答和纠错沉淀回知识页；发现不对时，使用者需要能顺着 `sources` 查原文、提修正，而不只是给最终答案点个赞或踩。小团队内靠 Git 和评审习惯还能运转，一旦推到大团队，对使用者的参与成本要求并不低。

### 2. 固定目录树只是起点，往后要靠「链接 + 多套索引 + 允许重构」

我现在的 Wiki 仍然按 `projects/`、`decisions/`、`concepts/`、`lessons/` 划分目录，顶部只有一份全库共用的 `index.md`。在几十到几百页的规模下够用，但这个结构有个硬局限：**目录树提前锁死了一种分类视角**，而同一条带语境的知识，往往同时服务于好几种不同任务。

更合理的演进方向，是别为了检索方便去拆碎知识页本身的语境，而是：
- 靠双向链接把相关知识点连起来；
- 针对不同任务维护**多套索引**，索引跟着使用反馈调，不轻易破坏原文语境；
- 接受知识结构会随新任务变化，定期**合并、拆分甚至重构**旧页面，而不是只往库里追加新文件。

### 3. 还没定论的职责边界：「侧重召回原文」还是「侧重维护知识」

在真实团队里，关于知识库到底该管多深，一直有两种针锋相对的路线：

| 路线 | 核心主张 | 代价与风险 |
|---|---|---|
| **侧重召回原文** | 维护者不替模型提前下结论，重点是精准找到最相关、可信的原始资料给模型读，效果看任务解没解决。 | 每次推理从零理解，跨多份文档做综合和持续纠错时成本高。 |
| **侧重知识维护** | 必须沉淀带具体语境的提炼结论，并让使用者在任务中排查、纠错，推动知识库演进。 | 谁有权改结论、怎么防编译稿反客为主压过权威原文、维护开销值不值，都需要拿真实案例验证。 |

我自己现在的折中方案，是用 `raw/` 保留不可改写的原文指针，用 `sources` 和 `supersedes` 强约束编译页必须可回溯，相当于在两条路线之间留一条退路。但精细维护的 Wiki 相比直接召回原文究竟多带来多少评审或研发收益，目前还没有通用定论，仍然需要针对自己的业务拿具体用例去测。

## 六、小结：按数据形态选型，不要把索引当主存

兜了一圈回来，我觉得现阶段最稳妥的原则很简单：**先把「事实怎么存」和「内容怎么搜」拆成两层，再根据数据形态和团队维护意愿选路线。**

| 你的数据长什么样 | 建议怎么搭 |
|---|---|
| 会随时间演化的团队文档、架构决定、故障复盘、小说设定（10 到 1,000 页） | **Git 驱动 LLM Wiki**：Markdown + 完整适用语境 + `sources` / `supersedes` + CAS 写锁 + 写入即检。这个规模下靠 `index.md` 和词法搜索足够快，省掉维护向量库的精力。 |
| 用户偏好和明确交代的长期规则 | **受控个人记忆页**：限制只有用户发起的回合可写，直接落成普通 Markdown，防间接注入，随时可审可回滚。 |
| 十万级客服工单、原始日志、海量 PDF 与法规库 | **混合 RAG（BM25 + 向量 + Rerank）**：语料太大、更新太快，无法逐篇预编译，精准召回原文仍是唯一经济方案。 |
| 成长到超过 1,000 页的大型 LLM Wiki | **Git Wiki 做主存 + 混合向量/BM25 叠作可重建索引**：依然保持 Markdown 为唯一事实源，只在单份索引扫不动时，把多套任务索引或 RRF 向量检索叠上去，不另建第二套知识库。 |

如果你正在给自己的 Agent 加长期记忆，不妨先别急着接向量数据库。先建一个带 `sources`、`supersedes` 和 CAS 校验的本地 Git 目录，把这 100 行代码跑顺；一边在真实任务里用、一边把暴露出的语境缺失补回来。等哪天目录里的页面真长到几百上千页、词法搜索开始漏召回了，再把 Embedding 索引叠上去，成本低得多，系统也干净得多。

---

**源码与设计记录参考：**
- Wiki 领域模型与 CAS 写入：[wiki/domain.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/wiki/domain.ts) · [wiki/service.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/wiki/service.ts)
- 线索门控与混合 RRF 检索：[recall/cues.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/recall/cues.ts) · [embedding/vector-recall.ts](https://github.com/Chengchcc/crewdesk/blob/master/packages/embedding/src/vector-recall.ts)
- 相关决策记录：[ADR 0078（下线向量知识包）](../adr/0078-one-knowledge-surface.md) · [ADR 0065（记忆写入授权边界）](../adr/0065-memory-producer.md) · [ADR 0058（统一召回入口）](../adr/0058-unified-recall.md)
- 外部参考：[Karpathy LLM Wiki Gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) · [Vishal Mysore: RAG vs. Agent Memory vs. LLM Wiki](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)
