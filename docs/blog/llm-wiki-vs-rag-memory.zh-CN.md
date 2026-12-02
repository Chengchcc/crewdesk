---
title: 做 Agent 长期记忆踩完一圈坑后，我为什么把向量知识库换成了 Git Wiki
description: RAG、Agent Memory 和 LLM Wiki 到底怎么选？复盘我在自研 Agent 项目里同时做过这三套方案后的真实踩坑、提示词注入边界，以及可直接复用的 Git Wiki、CAS 乐观锁、线索门控与 RRF 混合检索实现。
date: 2026-12-02
tags: LLM Wiki, RAG, Agent Memory, 混合检索, 工程实践
image: screenshots/llm-wiki-vs-rag-memory-zh.svg
---

# 做 Agent 长期记忆踩完一圈坑后，我为什么把向量知识库换成了 Git Wiki

去年开始写自己的多 Agent 工具 [CrewDesk](https://github.com/Chengchcc/crewdesk) 时，我和大多数人一样，第一时间给它接了向量知识库。

跑了两个月，我发现一个很反直觉的现象：代码里那套带 Embedding、支持按 Agent 挂载的「知识包」模块，自始至终只躺着 2 条内置测试数据，没人维护；而我自己平时记架构决定、故障复盘和项目约定，最后全手写进了 Git 仓库里的 Markdown 文件。

更麻烦的是另一件事。后来我又给 Agent 接了本地 SQLite 向量记忆库，想让它跨会话记住偏好。结果真机联调第一天就撞上了两件事：先是「写进去了却永远搜不到」，顺藤摸瓜查完代码，又发现如果把 Agent 工作区里的记忆文件自动同步回服务端召回，会直接开出一个持久化的提示词注入漏洞。

这篇笔记记录我把 **RAG、Agent Memory、LLM Wiki** 三套方案都写进代码并真机跑过之后的复盘。就算你不用我的项目，下面这套数据结构、CAS 防冲突写法、线索门控正则和 RRF 降级检索代码，也可以直接搬进自己的 Agent 系统。

![LLM Wiki 与 RAG 记忆架构对比：纯 RAG 查询时临时拼凑，Git Wiki 写入时编译，并在需要时叠加线索门控与混合检索](../screenshots/llm-wiki-vs-rag-memory-zh.svg)

## 一、先分清一件事：三者差在「推理发生在哪一步」

讨论「LLM Wiki 还是 RAG」时，很多人会直接比工具，比如 Markdown 对比向量数据库，Obsidian 对比 Mem0。其实真正决定系统形态的问题只有一个：**大模型在哪个环节花算力，把零散信息整理成结论？**

结合 [Andrej Karpathy 的 LLM Wiki 思路稿](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) 与 [Vishal Mysore 的三方对比](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)，可以把三类方案拆成这张表：

| 对比项 | 纯 RAG | Agent Memory | LLM Wiki |
|---|---|---|---|
| 回答的问题 | 文档里写了什么 | 这个用户说过什么 | 关于这个主题已知什么 |
| 推理时机 | 查询时（每次临时拼答案） | 写入抽事实，查询再取回 | 写入时（整理一次，反复复用） |
| 默认状态 | 无状态 | 按用户持久化 | 领域知识持续累积 |
| 常见短板 | 切块打碎结构，旧切片易压过新结论 | 懂用户，不懂领域文档 | 写入出错会扩散，需要维护约束 |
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

Karpathy 的原稿只给了方向，真写进多 Agent 系统里会立刻冒出三个工程问题：**怎么溯源、并发写怎么不覆盖人工修改、写入出错怎么不越滚越大。**

我在 `apps/backend/src/features/wiki/` 里没引入任何数据库或图引擎，就用纯文件系统加本地 Git，核心逻辑拆开看其实只有三块。

### 1. 文件格式：把出处和替代链写进 Frontmatter

一篇能长期维护的 Wiki 页面，长这样：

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

服务端不自动同步工作区里的 `.oma/memory/learned.md`。
所有产品级长期记忆必须由 `authorization === "user"` 的回合通过 `remember` 写入
`personal/<agentId>/memories.md`，详见 [[PA 权限模型]]。
```

这里有两个小设计很省事：

- **原始对话只存指针，不拷全文。** `raw/conversations/` 里只记录 `conversation: <id>` 和 `range: 140-168`（对话账本序号区间），不把聊天记录复制一份塞进 Wiki，免得和原账本漂移。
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

### 3. 防错误扩散：写入当场返回 `lint` 结果

LLM Wiki 最大的隐患，是模型写入时编造或漏掉出处，以后每次查询都会顺着错页继续错下去。

我发现每周定时巡检其实治标不治本。隔了一周查出某页没写来源，当时写这页的上下文早没了，谁也补不回来。最省成本的做法，是把 `findingsFor` 检查直接塞进 `create` 和 `patch` 的返回值里：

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

写完页面立刻把 `unsourced`、`orphan` 和悬空的 `supersedes` 弹回给写入方，趁对话上下文还在，当场就能把出处和双链补齐。凌晨 4 点的定时 `wiki_lint` 巡检只用来兜底修补孤儿页，而且不发人工通知，不打扰人。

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

## 五、总结：按数据形态选型，不要把索引当主存

兜了一圈回来，我觉得最核心的一条经验其实很简单：**把「事实怎么存」和「内容怎么搜」拆成两层。**

| 你的数据长什么样 | 建议怎么搭 |
|---|---|
| 会随时间演化的团队文档、架构决定、故障复盘、小说设定（10 到 1,000 页） | **Git 驱动 LLM Wiki**：Markdown + `sources` + `supersedes` + CAS 写锁 + 写入即检。这个规模下靠 `index.md` 和词法搜索足够快，省掉维护向量库的精力。 |
| 用户偏好和明确交代的长期规则 | **受控个人记忆页**：限制只有用户发起的回合可写，直接落成普通 Markdown，防间接注入，随时可审可回滚。 |
| 十万级客服工单、原始日志、海量 PDF 与法规库 | **混合 RAG（BM25 + 向量 + Rerank）**：语料太大、更新太快，无法用 LLM 逐篇编译，查询时检索仍是唯一经济方案。 |
| 成长到超过 1,000 页的大型 LLM Wiki | **Git Wiki 做主存 + 混合向量/BM25 叠作可重建索引**：依然保持 Markdown 为唯一事实源，只在 `index.md` 扫不动时，把 RRF 向量检索直接加在 Wiki 上面，不要再建第二套知识库。 |

如果你正在给自己的 Agent 加长期记忆，不妨先别急着接向量数据库。先建一个带 `sources`、`supersedes` 和 CAS 校验的本地 Git 目录，把这 100 行代码跑顺；等哪天目录里的页面真长到几百上千页、词法搜索开始漏召回了，再把 Embedding 索引叠上去，成本低得多，系统也干净得多。

---

**源码与设计记录参考：**
- Wiki 领域模型与 CAS 写入：[wiki/domain.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/wiki/domain.ts) · [wiki/service.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/wiki/service.ts)
- 线索门控与混合 RRF 检索：[recall/cues.ts](https://github.com/Chengchcc/crewdesk/blob/master/apps/backend/src/features/recall/cues.ts) · [embedding/vector-recall.ts](https://github.com/Chengchcc/crewdesk/blob/master/packages/embedding/src/vector-recall.ts)
- 相关决策记录：[ADR 0078（下线向量知识包）](../adr/0078-one-knowledge-surface.md) · [ADR 0065（记忆写入授权边界）](../adr/0065-memory-producer.md) · [ADR 0058（统一召回入口）](../adr/0058-unified-recall.md)
- 外部参考：[Karpathy LLM Wiki Gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) · [Vishal Mysore: RAG vs. Agent Memory vs. LLM Wiki](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6)
