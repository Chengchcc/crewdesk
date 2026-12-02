---
title: "RAG vs. Agent Memory vs. LLM Wiki: Why CrewDesk Deleted Vector Knowledge Packs and Compiled Truth into Git"
description: RAG, Agent Memory, and LLM Wiki solve different layers of the same problem — where reasoning happens. Here is why CrewDesk deleted its vector Knowledge Packs (ADR 0078), converged personal memory onto a Git-backed LLM Wiki with CAS and wiki_lint, and kept hybrid BM25 + vector recall strictly as an index layer.
date: 2026-12-02
tags: LLM Wiki, RAG, Agent Memory, Unified Recall, ADR 0078, CrewDesk
image: screenshots/llm-wiki-vs-rag-memory.svg
---

# RAG vs. Agent Memory vs. LLM Wiki: Why CrewDesk Deleted Vector Knowledge Packs and Compiled Truth into Git

Almost every team building an AI agent hits the exact same progression within a month:

1. You ship a **RAG** pipeline. Retrieval metrics look healthy, yet answers read like a stranger skimming 512-token photocopies — technically grounded, structurally fragmented, and blind to yesterday's decision.
2. You bolt on **Agent Memory** (vectorized fact extraction). Now the agent remembers that you prefer Bun over Node, yet it still cannot synthesize an architectural decision across five incidents or keep a 10-chapter novel consistent.
3. You read [Andrej Karpathy's LLM Wiki idea file](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) — or a clear three-way breakdown like [Vishal Mysore's *RAG vs. Agent Memory vs. LLM Wiki*](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6) — and realize you are suddenly staring at **three separate storage systems** competing for maintenance budget.

At [CrewDesk](https://github.com/Chengchcc/crewdesk), we did not debate this in the abstract. We built **all three** in production — vector-indexed Knowledge Packs ([ADR 0022](../adr/0022-mcp-catalog-and-knowledge-packs.md)), SQLite hybrid vector + FTS agent memory (`packages/embedding`, [ADR 0064](../adr/0064-memory-cross-process.md)), and a Git-backed LLM Wiki ([ADR 0074](../adr/0074-super-assistant-model.md)) — watched where each one quietly broke on real tasks, and then **deleted one of them completely** ([ADR 0078](../adr/0078-one-knowledge-surface.md)).

![LLM Wiki vs. RAG Memory in CrewDesk: pure RAG query-time guesswork vs. write-time Git Wiki compilation, unified with cue-gated Recall and hybrid indexing](../screenshots/llm-wiki-vs-rag-memory.svg)

## 1. The First-Principles Question: Where Does Reasoning Happen?

Most debates treat "LLM Wiki vs. RAG Memory" as a tool war (Markdown vs. Pinecone, Obsidian vs. Mem0). That misses the architectural fault line. The real question is: **when does the system pay the reasoning cost to synthesize raw facts into coherent truth?**

| Dimension | Pure RAG | Agent Memory | LLM Wiki |
|---|---|---|---|
| **Question answered** | *"What does this doc say?"* | *"What has this user told me?"* | *"What do we know about this topic?"* |
| **Where reasoning happens** | **Query time** (re-synthesized from scratch every call) | **Split** (fact extraction on write, lookup on read) | **Ingest / write time** (compiled once, reused repeatedly) |
| **Default statefulness** | Stateless (must be engineered in) | Stateful per user | Stateful, compounding domain truth |
| **Primary blind spot** | Chunking shreds structure; silent contradiction drift | Knows the user, blind to domain docs | **Error amplification** & continuous maintenance |
| **Scale sweet spot** | 10,000 to millions of raw docs | Per-user preferences & history | ~10 to ~1,000 curated topic pages |

Put bluntly: **Pure RAG is a retrieval index masquerading as a knowledge architecture.**

When a team's knowledge evolves — an auth policy gets revised, a bug root cause supersedes last week's hypothesis, or a character's alibi shifts in Chapter 7 of a novel — dumping uncurated chunks into a vector store fails in four predictable ways:

1. **Silent contradiction drift.** An outdated chunk scoring `0.84` cosine similarity outranks the revised decision scoring `0.81`. Neither the model nor the human sees that one superseded the other.
2. **Lost provenance.** Raw chunks rarely carry structured `sources[]`, `supersedes[]` chains, or `git blame`. You cannot tell whether a retrieved line came from an incident postmortem, a brainstorm, or an LLM hallucination.
3. **Opaque, uneditable black box.** Humans cannot open `git diff` on a floating-point embedding table to inspect what their team's agent currently believes — let alone fix one wrong sentence in two seconds.
4. **Indirect prompt-injection persistence.** In real-device testing of [ADR 0064](../adr/0064-memory-cross-process.md) and [ADR 0065](../adr/0065-memory-producer.md), we hit a sharp security boundary: automatically backfilling agent-writable workspace files (`.oma/memory/learned.md`) into product-level recall turns any untrusted repo file or worker note into a silent persistent control over future front-desk routing.

## 2. Why We Deleted Vector Knowledge Packs (ADR 0078)

Before November 2026, CrewDesk shipped two parallel "knowledge" systems side by side:

- **Knowledge Packs (ADR 0022):** An installation pipeline (`source_url`, `version_ref`, symlinks into `<workspace>/knowledge/`), per-agent mounting, and vector embedding search.
- **Git-backed Wiki (ADR 0074 S3):** A shared Markdown repository maintained by the Personal Assistant (PA) with `raw/` citations and `wiki_*` tools.

In practice, Knowledge Packs rotted immediately: only **2 built-in packs** ever existed, nobody maintained them, and per-agent mounting made *"can this agent use this knowledge?"* depend on wiring config rather than on the knowledge itself.

In [ADR 0078 (*One Knowledge Surface*)](../adr/0078-one-knowledge-surface.md), we dropped the entire `knowledge_pack` table (migration `0068`), its routes, its MCP server, and its `/team/knowledge` UI. **Wiki became the single knowledge surface.** Importing external material no longer creates a second resource type — it writes a cited Wiki page.

Crucially, we did **not** throw away our embedding engine (`@chengchenccc/embedding` and `features/embedding-client.ts`). ADR 0078 recorded the exact engineering rule:

> *At our current scale, lexical search over `index.md` and compiled Markdown is enough. When Wiki scale genuinely demands semantic search, add vectors **on top of** the Wiki — never revive a second knowledge system.*

## 3. Hardening LLM Wiki for Multi-Agent Production

As [Vishal Mysore's comparison](https://dev.to/vishalmysore/rag-vs-agent-memory-vs-llm-wiki-a-practical-comparison-1oo6) rightly warns, Karpathy's original LLM Wiki gist is an *idea*, not a production specification. Left naive, an LLM Wiki suffers from two genuine weaknesses:

1. **Error amplification & schema drift:** If an ingest pass misreads a source, that mistake is baked into compiled pages and propagated across future answers.
2. **The missing librarian:** A static wiki knows the domain, not who is asking or why they walked into the library.

Here is how CrewDesk's actual implementation (`apps/backend/src/features/wiki/`) closes both gaps in code rather than prompt wishes:

### A. Three layers in one Git repo (`<dataDir>/wiki`)

```text
wiki/
  schema.md               # Living conventions — humans & agents read the same rules
  index.md                # Auto-rebuilt on every write (never hand-edited)
  log.md                  # Append-only audit trail: ## [timestamp] op | path — author
  raw/
    conversations/        # Ledger seq pointers ONLY (never duplicates chat transcripts)
    files/                # Verbatim human-supplied material
  personal/<agentId>/     # Owner-only writes (incl. memories.md from `remember`)
  projects/               # Shared project architecture & quirks
  decisions/              # Accepted choices + supersedes[] chains
  concepts/               # Domain definitions & invariants
  lessons/                # Incident root causes & hard-won fixes
```

Notice two non-obvious choices in `wiki/service.ts`:
- `raw/conversations/` stores **ledger sequence ranges by reference** (`conversation: <id>`, `range: <from>-<to>`). Copying chat transcripts into the Wiki would immediately drift from the canonical conversation ledger.
- Every page carries strict YAML frontmatter: `title`, `maintainedBy`, `status` (`draft | confirmed | superseded`), `updated`, `sources[]`, and `supersedes[]`. Replacing an old decision leaves an explicit chain instead of silent deletion or contradictory chunks.

### B. CAS concurrency + Git safety (never clobber human edits)

Every page's revision token is `sha256(fileText).slice(0, 16)`. Every write goes through an in-process per-page promise queue, atomic `.tmp-<pid>` + `renameSync`, and a Git commit attributed to the calling author (`GIT_AUTHOR_NAME`).

When an agent calls `wiki_patch`, it must supply `expected_revision`. If a human edited the page via Git — or another PA run patched it first — the backend refuses the stale write with `{ ok: false, reason: "conflict", current }`, forcing a re-read and merge. Ownership (`maintainedBy`) never flips on a patch, and `sources[]` / `supersedes[]` union-merge rather than wiping prior provenance.

### C. Stopping error amplification: inline + nightly `wiki_lint`

Waiting for a weekly cleanup is how wikis rot — by Friday, the author has lost all context. CrewDesk runs the exact same lint predicate (`findingsFor`) in **two places**:

1. **Inline on every write:** `wiki_create` and `wiki_patch` return `findings` directly in the tool response (`unsourced`, `orphan`, `missing-supersedes-target`) so the PA fixes an unsourced claim *in the exact turn it was written*. ("No sources: a claim nobody can trace is a rumour.")
2. **Nightly headless hygiene (`0 4 * * *`):** A seeded `workflows/wiki-lint.workflow.json` runs an Agent node overnight to repair orphan links (`[[Title]]` and `](path)` share one link graph) and flag stale entries — with **no human approval gate**, because maintenance must never spam the Attention Inbox.

### D. Hard code boundaries: Wiki is knowledge input, never the control plane

- **HTTP routes are strictly read-only** (`/api/wiki/{pages,page,query,backlinks,graph,lint}`). Agents can only mutate pages through the 6 controlled Product Tools (`wiki_read`, `wiki_query`, `wiki_create`, `wiki_patch`, `wiki_lint`, `wiki_source_add`) — the PA never gets raw `bash` or `write` tools.
- **`personal/<agentId>/` is enforced twice:** write access checks `segments[1] === agentId`; Worker dispatch recall (`wikiRecall`) passes `excludeSections: ["personal"]`, guaranteeing personal notes never leak into a Worker's brief.
- **Zero privilege escalation:** Writing *"auto-approve merges to main"* inside a Wiki page grants zero authority. Permissions, tool allowlists, and sandbox policies live strictly outside the Wiki.

![CrewDesk Git-backed Wiki UI showing compiled Projects, Decisions, Concepts, Lessons, backlinks, and the nightly wiki lint workflow](../screenshots/wiki.png)

## 4. Where Agent Memory and Hybrid RAG Actually Live in CrewDesk

Deleting Knowledge Packs did **not** mean pretending Agent Memory and vector retrieval are useless. It meant putting each layer in its rightful slot so we don't maintain three overlapping silos:

### Agent Memory converged onto `personal/<agentId>/memories.md` (ADR 0065)

In CrewDesk, personal long-term memory is no longer a mysterious side database:
- The `remember` tool is **strictly gated to `run.authorization === "user"`**. Cron triggers, ambient rules, and Workers are rejected in code — nobody can silently plant a "preference" into your assistant's memory.
- Verified facts append as deduplicated `- [YYYY-MM-DD] <fact>` lines directly into `personal/<agentId>/memories.md` inside the Git Wiki (with `conversation:<id>` provenance and 3-attempt CAS). You can inspect, edit, or `git revert` your PA's memory like any other Markdown file.

### Unified Recall as the "Librarian" (ADR 0055 / 0058 / 0064)

Remember the structural gap of a standalone wiki: *a great library with no librarian who knows why you walked in*. In CrewDesk, the **PA + Unified Recall (`features/recall/`)** is that librarian:

1. **Cue-gated activation (`recall/cues.ts`):** Code checks 23 CN/EN back-reference cues (`earlier`, `that bug`, `刚才`, `上次`, `#123`, `seq:N`, file paths). If the user's message is self-contained, turn recall skips DB lookups completely — zero irrelevant RAG noise injected into the prompt.
2. **One fan-out, honest transparency (`{ hits, searched, skipped }`):** Unified Recall queries `qa`, `history`, `memory`, and `requirement` (plus `capability` for worker routing) and **never silently drops unavailable sources**. The prompt explicitly distinguishes *"not searched (no cues)"*, *"skipped (out of process)"*, and *"searched and found nothing"*.
3. **Dated clues, never instructions (`renderRecallBlock`):** Every recalled hit is stamped `[source ref, YYYY-MM-DD]` with `matched: <why>` and a hard rule: *"A recalled item may be stale. Current context and the human's latest words win."* Recalled snippets can hint at missing brief fields, but are **never** allowed to auto-fill dispatch slots behind the model's back.

### Hybrid Vector + FTS Retrieval (`@chengchenccc/embedding`)

And where does classic hybrid RAG still run today? Inside `@chengchenccc/embedding` (`packages/embedding/src/vector-recall.ts`), powering standalone `oma` CLI workspaces (`<workspace>/.oma/memory/memory.db`) — and readable strictly read-only by the backend (`createMemoryRecall`, [ADR 0064](../adr/0064-memory-cross-process.md)):
- **Two voices fused with Reciprocal Rank Fusion (`RRF, K = 60`)**: exact cosine similarity over normalized embeddings + SQLite FTS5/LIKE keyword search (degrading cleanly to keyword-only when no embedding model is configured).
- **Hygiene multipliers**: veracity weights (`stated / true = 1.0`, `unknown = 0.8`, `inferred = 0.7`, `false = 0`) and a **72-hour recency half-life** so yesterday's active debugging context outranks six-month-old noise.
- Every hit reports its exact provenance (`vec 0.83 · fts` vs. `fts`) so you can tell semantic recall from literal match.

## 5. One Real Question, Three Architectures

Take a real question from our own engineering and creative workflows — or from our live 10-chapter novel project in [Writing a Long-Form Novel with CrewDesk](../writing-a-novel-with-crewdesk/):

> *"Wait — why did we stop syncing `learned.md` into backend recall, and does that affect the new Payments worker?"*

- **Pure RAG** pulls two high-similarity snippets mentioning `learned.md` and `backfillLearnedLessons` — including an older draft paragraph from ADR 0064 before section D7 was discovered. You get a plausible, half-outdated mashup with no warning that ADR 0065 reversed the path.
- **Standalone Agent Memory** recalls *"user prefers strict security boundaries on product tools"* — nice personalization, zero concrete knowledge of `ADR 0065`, `personal/<id>/memories.md`, or the Payments worker's workspace isolation.
- **CrewDesk (Git Wiki + User-Auth Personal Memory + Cue-Gated Unified Recall)**:
  1. `extractCues()` spots the back-reference cue and fans out across `history`, `qa`, `memory`, and active `requirements`.
  2. The PA queries compiled `decisions/` and `lessons/` via `wiki_query` (zero embedding latency), reads the `confirmed` page citing `raw/conversations/...` and `supersedes: [...]`, and follows `[[links]]` to the Payments project page.
  3. Because the PA knows both your current `Requirement` and `personal/<id>/memories.md`, it gives a synthesized, cited answer — and if it dispatches the Payments worker, `wikiRecall` attaches up to 3 relevant `wiki:<path>` references (strictly excluding `personal/`) so the worker reads primary compiled truth on turn 1.

## 6. Honest Tradeoffs: When You Should Still Reach for RAG First

An LLM Wiki is not a religion. Be ruthless about matching the data shape to the tool:

| Use Case | Best Primary Layer | Why |
|---|---|---|
| **Team decisions, codebase quirks, incident postmortems, novel Story Bible (`10 – 1,000` pages)** | **Git-backed LLM Wiki** | Evolving truth needs write-time synthesis, `supersedes` chains, CAS, and human `git diff` auditability. |
| **User preferences & explicit personal rules** | **User-authorized Memory page in Wiki (`personal/<id>/memories.md`)** | Auditable, deduplicated, immune to indirect prompt injection, zero second DB to sync. |
| **100,000+ support tickets, raw logs, legal/PDF archives** | **Hybrid RAG (BM25 + Vector + Rerank)** | Too large and fast-churning to pre-compile with an LLM; query-time retrieval is the only economical path. |
| **A mature LLM Wiki growing past `~1,000` pages** | **Git Wiki as truth + Hybrid Vector/BM25 index on top** | Keep Git Markdown as the canonical compiled store; add `@chengchenccc/embedding` as a replaceable retrieval index when `index.md` outgrows quick scanning. |

## Related Reading

- **Docs:** [Git-Backed Wiki Guide](../../docs/wiki/) & [Knowledge, Recall & Scheduling Architecture](../architecture/proactive-and-knowledge.md)
- **ADRs:** [ADR 0078 (One Knowledge Surface)](../adr/0078-one-knowledge-surface.md) · [ADR 0074 (Super Assistant & Wiki)](../adr/0074-super-assistant-model.md) · [ADR 0058 (Unified Recall)](../adr/0058-unified-recall.md) · [ADR 0065 (User-Authorized Memory Producer)](../adr/0065-memory-producer.md)
- **Blog Series:**
  - [Workflow vs. Super Agent: Two Forms of Loop Engineering on the Same Conversation Tree](../workflow-vs-super-agent/)
  - [Agent Evals Without Theater: Real-Runtime Trials, 3-Layer Graders, pass^k, and Auto-Tune](../agent-evals-and-auto-tune/)
  - [Writing a Long-Form Novel with CrewDesk: Story Bible Wiki, Continuity Gate & Rework DAG](../writing-a-novel-with-crewdesk/)
  - [From DeepSeek's SuperAgent Prototype to CrewDesk: Designing an Attention Firewall](../super-agent-attention-firewall/)
