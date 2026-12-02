---
title: "Writing a Long-Form Novel with CrewDesk: Story Bible Wiki, Continuity Gate & Rework DAG"
description: Why single-prompt AI fiction falls apart after Chapter 5 — and a complete, runnable CrewDesk setup using a Git-backed Story Bible Wiki, a 3-role editorial team, budgeted workflow rework loops, and Rewind/Replay for alternate plot turns.
date: 2026-11-30
tags: Practice, Novel Writing, Workflow DAG, Git Wiki, CrewDesk
image: screenshots/novel-studio-pipeline.svg
---

# Writing a Long-Form Novel with CrewDesk: Story Bible Wiki, Continuity Gate & Rework DAG

We built [CrewDesk](https://github.com/Chengchcc/crewdesk) for software engineering teams, yet one of the cleanest stress tests for a multi-agent system turns out to be **writing a long-form novel**.

A 100,000-word novel breaks single-agent chat in the exact same ways a large codebase does:

1. **Continuity amnesia after Chapter 5.** Once early chapters roll out of the context window, a character who broke their left wrist in Chapter 3 casually swings a sword two-handed in Chapter 9, or a three-day mountain crossing suddenly takes an afternoon.
2. **Self-grading blindness.** Asking the same agent that just drafted a scene to "check for plot holes and clichés" rarely catches voice drift or dropped foreshadowing.
3. **Silent overwrites and runaway revision loops.** Letting one chat loop overwrite manuscript files directly ruins scenes you liked, while telling it to "revise until great" burns tokens endlessly.
4. **Author attention fatigue.** You want to make creative calls — pacing, emotional turns, ending choices — not babysit intermediate scratchpads.

Below is a concrete, reproducible blueprint for turning CrewDesk into a disciplined fiction studio using primitives already built into the console: **Git-Backed Wiki**, **PA + Specialist Workers**, **Workflow DAGs with budgeted rework edges**, and **Rewind/Replay**.

![CrewDesk Novel Studio Pipeline: Showrunner PA, Chapter Writer, Continuity Editor with 3-attempt rework budget, Author Review human gate, Archivist, and Living Git Wiki Story Bible](../screenshots/novel-studio-pipeline.svg)

## Step 1: Turn the Git Wiki into a Living Story Bible

Instead of stuffing worldbuilding notes into one giant system prompt or an opaque vector store, create a structured **Git Wiki** (`/wiki`) with four top-level folders:

- `characters/` — one Markdown page per major character (speech cadence, current physical state, what they *know* vs. what only the reader knows, active goals)
- `timeline/` — day-by-day chronology, travel times, and chapter anchors
- `foreshadowing/` — a ledger of every planted clue, which chapter introduced it, and whether it is still open or paid off
- `world-rules/` — hard constraints (magic/tech costs, geography, faction politics)

Because CrewDesk's Wiki is plain Markdown committed to Git, every canon update is diffable, cites its source chapter under `raw/`, and uses **CAS-safe `wiki_patch`** so concurrent edits never clobber each other. Pair it with a weekly `/reminder_manage` cron job running `wiki_lint` to flag orphaned references or forgotten plot threads.

![CrewDesk Git-Backed Wiki acting as a structured, source-cited knowledge base](../screenshots/wiki.png)

## Step 2: Assemble a 3-Role Editorial Team (+ Front-Desk Showrunner)

Register a normal Git repository for your manuscript (`chapters/ch-01.md`, `chapters/ch-02.md`, ...) in **Projects**, then define four distinct roles in **Members** (each with its own `SOUL.md`):

| Role | CrewDesk Tier | Responsibility & Hard Boundary |
|---|---|---|
| **Showrunner (PA)** | Front Desk (`no bash / no writes`) | Talks with you about arc structure, pacing, and themes; turns each chapter plan into a tracked **Requirement** (scene beats, POV rules, must-hit clues); never directly mutates manuscript files. |
| **Chapter Writer** | Worker (`isolated git copy`) | Reads the relevant Wiki pages, drafts `chapters/ch-N.md` inside an isolated branch (`agent/<runId>`), and pushes without touching `main`. |
| **Continuity Editor** | Second Worker (Delivery Gate) | Independently audits the draft against the Wiki Story Bible: checks timeline math, character knowledge boundaries, dropped foreshadowing, and repetitive AI phrasing. |
| **Story Archivist** | Worker | Runs *only after you approve a chapter* — extracts new canonical facts and patches the Git Wiki with chapter citations. |

Keeping the **Showrunner PA** physically unable to edit manuscript files is surprisingly freeing: you can brainstorm wild alternate twists for twenty minutes without worrying that an overeager assistant just rewrote Chapter 8 behind your back.

## Step 3: Wire the Chapter Pipeline with Budgeted Rework & a Human Gate

Open **Work → Workflows** (`/workflows`) — or invoke `/workflow_design` in the PA side panel — and save this schema-valid `*.workflow.json` DAG. Notice two features doing real work here:

- **Budgeted `rework` edges**: If `continuity_audit` returns `passed: false`, it sends the draft back to `draft_chapter` with its structured `revisionNotes` — **capped at 3 attempts** (`onExhausted: "human"`), so it can never spin forever.
- **Human gate (`author_review`)**: Once continuity passes, execution pauses cleanly (`waiting_human`) and drops a structured review form into `/today` (and Lark/Feishu if connected). You read the chapter on your own schedule and pick `approve`, `revise`, or `hold`.

```json
{
  "version": 1,
  "id": "novel-chapter-pipeline",
  "meta": {
    "name": "Novel Chapter Pipeline",
    "description": "Draft a chapter in a shared Git worktree, audit continuity against the story bible with a 3-attempt rework budget, pause for author review, sync canon facts, and publish.",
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
      "question": "This chapter passed continuity review. Approve to sync canon facts and publish, request another revision pass, or hold.",
      "form": {
        "decision": {
          "type": "enum",
          "label": "Editorial decision",
          "options": ["approve", "revise", "hold"],
          "required": true
        },
        "notes": { "type": "textarea", "label": "Author notes (optional)", "required": false }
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

*(Validated against CrewDesk's `@chengchenccc/workflow` `parseWorkflow()` schema and routing engine — drop it into `/workflows` and swap the three `agentId` values plus `repo` to match your Members and Project.)*

![CrewDesk Workflow DAG editor showing agent, script, and human gate nodes with conditional branches](../screenshots/workflow-execution.png)

## Step 4: Use Rewind / Replay for Alternate Plot Branches

Suppose Chapter 12 passes continuity, yet the climactic dialogue feels too polite. Instead of rewriting prompts from scratch and losing the first draft:

1. Open the Chapter Writer's run and click **Rewind / Replay**.
2. Override one knob — swap the model (say, compare Claude Sonnet vs. DeepSeek prose cadence), raise effort, or tighten a beat instruction in the prompt.
3. Compare the forked draft against the original branch, keep whichever hits harder, and let the Archivist sync only the winning canon to your Git Wiki.

## Step 5: Real Output from a Live Novel — Adding a Visual Concept Artist Worker

This setup isn't hypothetical. We are actively running it on an open-source hard sci-fi novel, [**The Bubble Constant (《气泡常量》)**](https://github.com/Chengchcc/bubble-constant) (10 of 18 chapters drafted and audited in Git, complete with `STORY_BIBLE.md`, `wiki/characters/`, `wiki/threads/`, and per-chapter review reports).

Because CrewDesk isolates every role via its own `SOUL.md` and skill mounts, extending the text pipeline into a **visual production studio** required zero changes to the Showrunner, Chapter Writer, Continuity Editor, or Archivist:

1. Add a fifth Worker (`Visual Concept Artist`) bound to the same `ai-novel` project with a canvas-generation CLI skill mounted in its `.oma/skills/`.
2. The Worker reads `STORY_BIBLE.md` and `wiki/characters/*.md` to generate locked **2K character sheets** (Seedream 5.5) and writes each character's canvas reference Node ID into [`wiki/visual-bible.md`](https://github.com/Chengchcc/bubble-constant/blob/main/wiki/visual-bible.md).
3. Whenever a volume reaches a climax chapter, the Worker renders **16:9 key scene stills** by explicitly referencing those character Node IDs — locking faces, wardrobes, and visual motifs across the entire book.

![Six character sheets generated from the Git Wiki Story Bible of The Bubble Constant: Lin Zhou, Su Man, Shen Huaian, Zhou Ye, Tang Tang, and Chen Jingming](../screenshots/novel-characters-sheet.jpg)

Look at how the same character designs carry cleanly into multi-character key scenes directly from the manuscript:

![Chapter 8 concept still: Lin Zhou and Su Man crouching before 24 mining GPUs and five monitors showing distinct latent-space topologies during a thunderstorm](../screenshots/novel-scene-ch08-topology-zoo.jpg)

![Chapter 10 concept still: Zhou Ye in his Saturn tee grabbing Lin Zhou's shoulder as the flat-ring monitor turns emerald green while Su Man spins around by the server rack](../screenshots/novel-scene-ch10-flat-ring-green.jpg)

![Chapter 12 concept still: Chen Jingming, Lin Zhou, Su Man, and Zhou Ye standing before the Qinghai Lenghu plateau observatory's all-sky cosmic phase-bubble map](../screenshots/novel-scene-ch12-bubble-wall.jpg)

Every image is committed back to the novel's Git repository under `assets/` and cross-linked into each character's Wiki profile — turning the Story Bible into a single text-and-visual source of truth.

## Practical Tips Before You Start Chapter 1

- **Keep `SOUL.md` concrete about prose taste.** "Write well" produces generic AI cadence. Give the Chapter Writer explicit negatives ("no breathy cliffhangers every paragraph, no explaining a character's emotion right after showing their action") and give the Continuity Editor a concrete cliché blacklist.
- **Separate *canon* from *ideas*.** Only the Archivist writes to `/wiki` *after* your `approve` click. Unapproved brainstorms stay in chat or Requirements so rejected plot twists never pollute future chapters.
- **Review via `/today` or Lark on your phone.** The whole pipeline runs unattended until `author_review` — you spend your creative energy reading a vetted chapter and steering the story, not watching tokens stream.

If you want to see how CrewDesk unifies this kind of deterministic Workflow DAG with ad-hoc Showrunner PA steering on one conversation tree (so going off-script at a chapter review gate never loses context), read [Workflow vs. Super Agent: Manual Drive and L3 Autopilot on the Same Conversation Tree](../workflow-vs-super-agent/).
