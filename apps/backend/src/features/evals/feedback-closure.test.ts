import type { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiJsonAdvisor } from "../../infra/ai-advisor.js";
import { openDb } from "../../infra/sqlite/db.js";
import { createRequirementService, sqliteRequirementAdapter } from "../requirement/index.js";
import { EvalSqliteStore } from "./adapter-sqlite.js";
import {
  assessRequirementClosure,
  listRecentFeedbackForConversation,
  renderRecentFeedbackBlock,
} from "./feedback-closure.js";
import { createEvalService } from "./service.js";
import { createFsEvalSuiteStore } from "./suite-store.js";

function makeAdvisor(
  impl: (input: { systemPrompt: string; userPrompt: string }) => Promise<{
    data: unknown;
    modelId: string;
  } | null>,
): AiJsonAdvisor {
  return {
    askJson: impl as AiJsonAdvisor["askJson"],
  };
}

function insertRun(
  db: Database,
  row: {
    runId: string;
    conversationId: string;
    requirementId?: string | null;
    status?: string;
    replyText?: string;
    verification?: string | null;
    createdAt?: number;
    terminalAt?: number | null;
  },
): void {
  const now = row.createdAt ?? Date.now();
  const terminalResult = JSON.stringify({
    messages: row.replyText
      ? [{ role: "assistant", blocks: [{ type: "text", text: row.replyText }] }]
      : [],
    ...(row.verification ? { verification: { verdict: row.verification } } : {}),
  });
  db.query(
    `INSERT INTO agent_run
      (run_id, conversation_id, branch_id, agent_id, model_ref, idempotency_key, config_revision, requirement_id, status, terminal_result, created_at, terminal_at)
     VALUES (?, ?, 'br-1', 'agent-pa', '{"backendKind":"acp","modelId":"acp/oma"}', ?, 1, ?, ?, ?, ?, ?)`,
  ).run(
    row.runId,
    row.conversationId,
    `idem:${row.runId}`,
    row.requirementId ?? null,
    row.status ?? "completed",
    terminalResult,
    now,
    row.terminalAt === undefined ? now : row.terminalAt,
  );
}

describe("feedback-closure & PA feedback context", () => {
  let db: Database;
  let tmpDir: string;

  beforeEach(() => {
    db = openDb(":memory:");
    db.exec("PRAGMA foreign_keys = OFF");
    tmpDir = mkdtempSync(join(tmpdir(), "feedback-closure-test-"));
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test("returns none when no open requirement exists for the run", async () => {
    const reqSvc = createRequirementService({
      port: sqliteRequirementAdapter(db),
      idGen: () => "req-1",
    });
    insertRun(db, { runId: "run-1", conversationId: "conv-1", replyText: "Done!" });

    const res = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: null },
      { runId: "run-1", rating: "up" },
    );
    expect(res).toEqual({ action: "none" });
  });

  test("hard guardrail keeps requirement open without calling LLM when work or user ask is active", async () => {
    const reqSvc = createRequirementService({
      port: sqliteRequirementAdapter(db),
      idGen: () => "req-active",
    });
    const req = reqSvc.create({
      title: "写第一章大纲",
      goal: "完成第一章大纲和人物小传",
      originConversationId: "conv-1",
    });
    insertRun(db, {
      runId: "run-pa",
      conversationId: "conv-1",
      replyText: "我已派发 worker 正在写人物小传",
    });
    insertRun(db, {
      runId: "run-worker-live",
      conversationId: "conv-child",
      requirementId: req.requirementId,
      status: "running",
      terminalAt: null,
    });

    let llmCalled = 0;
    const advisor = makeAdvisor(async () => {
      llmCalled += 1;
      return { data: { action: "close", reason: "should not be called" }, modelId: "mock" };
    });

    const res = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: advisor },
      { runId: "run-pa", rating: "up" },
    );
    expect(res.action).toBe("keep_open");
    expect(llmCalled).toBe(0);
    expect(reqSvc.get(req.requirementId).requirement.status).toBe("open");
  });

  test("closes open requirement on thumbs-up when AI advisor approves, and reopens on thumbs-down", async () => {
    const reqSvc = createRequirementService({
      port: sqliteRequirementAdapter(db),
      idGen: () => "req-novel",
    });
    const req = reqSvc.create({
      title: "完成第一章初稿",
      goal: "输出约 3000 字的第一章正文",
      expectedDeliverables: "chapter-01.md",
      originConversationId: "conv-novel",
    });
    insertRun(db, {
      runId: "run-worker",
      conversationId: "conv-w",
      requirementId: req.requirementId,
      status: "completed",
      verification: "passed",
      replyText: "已生成 chapter-01.md",
    });
    insertRun(db, {
      runId: "run-pa-final",
      conversationId: "conv-novel",
      status: "completed",
      replyText: "第一章 3200 字初稿已经全部写完，保存在 chapter-01.md，请审阅。",
    });

    let seenPrompt = "";
    const advisor = makeAdvisor(async ({ userPrompt }) => {
      seenPrompt = userPrompt;
      return {
        data: { action: "close", reason: "第一章初稿已交付且用户点赞确认。" },
        modelId: "mock-fast",
      };
    });

    const closed = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: advisor },
      { runId: "run-pa-final", rating: "up" },
    );
    expect(closed).toEqual({
      action: "closed",
      requirementId: "req-novel",
      title: "完成第一章初稿",
      reason: "第一章初稿已交付且用户点赞确认。",
    });
    expect(seenPrompt).toContain("完成第一章初稿");
    expect(seenPrompt).toContain("chapter-01.md");

    const afterClose = reqSvc.get("req-novel").requirement;
    expect(afterClose.status).toBe("done");
    expect(afterClose.acceptedAt).toBeNumber();
    expect(afterClose.acceptedEvidence).toContain("feedback:up");
    expect(afterClose.acceptedEvidence).toContain("run:run-pa-final");
    expect(afterClose.acceptedEvidence).toContain("run:run-worker passed");

    // Clicking thumbs-down on the same run automatically reopens the auto-closed requirement
    const reopened = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: advisor },
      { runId: "run-pa-final", rating: "down", tags: ["incomplete"] },
    );
    expect(reopened.action).toBe("reopened");
    const afterReopen = reqSvc.get("req-novel").requirement;
    expect(afterReopen.status).toBe("open");
    expect(afterReopen.acceptedAt).toBeNull();
    expect(afterReopen.acceptedEvidence).toBeNull();
  });

  test("thumbs-down never reopens a requirement that was NOT auto-closed by that run", async () => {
    const reqSvc = createRequirementService({
      port: sqliteRequirementAdapter(db),
      idGen: () => "req-manual",
    });
    const req = reqSvc.create({
      title: "手动验收事项",
      goal: "人工在 Web 验收完成",
      originConversationId: "conv-m",
    });
    reqSvc.update(req.requirementId, {
      status: "done",
      acceptedAt: Date.now(),
      acceptedEvidence: ["run:other-run passed"],
    });
    insertRun(db, { runId: "run-m1", conversationId: "conv-m", replyText: "好的" });

    const res = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: null },
      { runId: "run-m1", rating: "down" },
    );
    expect(res).toEqual({ action: "none" });
    expect(reqSvc.get(req.requirementId).requirement.status).toBe("done");
  });

  test("fails safe to keep_open when AI advisor is unavailable or returns keep_open", async () => {
    const reqSvc = createRequirementService({
      port: sqliteRequirementAdapter(db),
      idGen: () => "req-safe",
    });
    reqSvc.create({
      title: "写整本小说",
      goal: "写完 10 章小说",
      originConversationId: "conv-s",
    });
    insertRun(db, {
      runId: "run-ch1",
      conversationId: "conv-s",
      replyText: "大纲先写好了，接下来是否开始写第一章？",
    });

    const noAdvisor = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: null },
      { runId: "run-ch1", rating: "up" },
    );
    expect(noAdvisor.action).toBe("keep_open");

    const keepOpenAdvisor = makeAdvisor(async () => ({
      data: { action: "keep_open", reason: "目前只完成了大纲，还有 10 章正文未开始。" },
      modelId: "mock-fast",
    }));
    const kept = await assessRequirementClosure(
      { db, requirementSvc: reqSvc, aiAdvisor: keepOpenAdvisor },
      { runId: "run-ch1", rating: "up" },
    );
    expect(kept.action).toBe("keep_open");
    expect(reqSvc.get("req-safe").requirement.status).toBe("open");
  });

  test("lists recent conversation feedback and renders live PA prompt block", () => {
    const store = new EvalSqliteStore(db);
    insertRun(db, { runId: "run-a", conversationId: "conv-fb", replyText: "reply A" });
    insertRun(db, { runId: "run-b", conversationId: "conv-fb", replyText: "reply B" });
    insertRun(db, { runId: "run-other", conversationId: "conv-other", replyText: "reply C" });

    expect(renderRecentFeedbackBlock(listRecentFeedbackForConversation(db, "conv-fb", 3))).toBe("");

    store.saveFeedback({
      feedbackId: "lark:run-a",
      runId: "run-a",
      rating: "down",
      tags: ["incomplete"],
      note: "少了结局部分",
    });
    store.saveFeedback({
      feedbackId: "lark:run-other",
      runId: "run-other",
      rating: "up",
      tags: [],
    });

    const recent = listRecentFeedbackForConversation(db, "conv-fb", 3);
    expect(recent).toHaveLength(1);
    expect(recent[0]?.runId).toBe("run-a");
    expect(recent[0]?.tags).toEqual(["incomplete"]);

    const block = renderRecentFeedbackBlock(recent);
    expect(block).toContain("## Recent Human Feedback in This Conversation");
    expect(block).toContain('- [down] run=run-a tags=[incomplete] note="少了结局部分"');
  });

  test("EvalService.submitFeedback upserts idempotently and never fails if closure hook throws", async () => {
    const sqliteStore = new EvalSqliteStore(db);
    const suiteStore = createFsEvalSuiteStore(join(tmpDir, "evals"));
    const svc = createEvalService({
      db,
      suiteStore,
      sqliteStore,
      ulid: () => "fb-auto",
      execution: {
        runAgentCase: async () => {
          throw new Error("unused");
        },
        runWorkflowCase: async () => {
          throw new Error("unused");
        },
      },
      feedbackHooks: {
        onFeedbackSaved: async () => {
          throw new Error("transient advisor error");
        },
      },
    });

    const first = await svc.submitFeedback({
      feedbackId: "lark:run-x",
      runId: "run-x",
      rating: "down",
      tags: [],
    });
    expect(first.feedback.feedbackId).toBe("lark:run-x");
    expect(first.feedback.rating).toBe("down");
    expect(first.requirementAction).toEqual({ action: "none" });

    const second = await svc.submitFeedback({
      feedbackId: "lark:run-x",
      runId: "run-x",
      rating: "down",
      tags: ["misaligned"],
    });
    expect(second.feedback.tags).toEqual(["misaligned"]);
    expect(svc.listFeedback({ runId: "run-x" })).toHaveLength(1);
  });
});
