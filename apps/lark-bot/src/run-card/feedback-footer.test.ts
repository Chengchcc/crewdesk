import type { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  getActiveRunCardByLarkMessage,
  getRunCardByLarkMessage,
  insertRunCard,
  openBindings,
  updateRunCard,
} from "../bindings-sqlite.js";
import { type CardActionDeps, handleCardActionLine } from "./card-actions.js";
import { type RunCardMeta, renderRunCard } from "./card-renderer.js";
import { initialRunCardState, type RunCardState } from "./card-state.js";

function collectIds(node: unknown, out: string[]): void {
  if (typeof node !== "object" || node === null) return;
  if (Array.isArray(node)) {
    for (const item of node) collectIds(item, out);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "element_id" && typeof value === "string") out.push(value);
    else collectIds(value, out);
  }
}

function completedState(feedback?: RunCardState["feedback"]): RunCardState {
  return {
    ...initialRunCardState(),
    phase: "streaming",
    output: "第一章正文已完成。",
    terminal: { status: "completed", error: null },
    ...(feedback ? { feedback } : {}),
  };
}

describe("Lark run card subtle feedback footer", () => {
  const meta: RunCardMeta = {
    runId: "run-fb-1",
    startedAt: Date.now() - 5000,
    roomUrl: "http://web/chat/c1",
    webUrl: "http://web/system/runs/run-fb-1",
  };

  test("unrated completed card renders subtle 👍/👎 ghost buttons; failed/live cards do not", () => {
    const completedJson = JSON.stringify(renderRunCard(completedState(), meta));
    expect(completedJson).toContain('"element_id":"fb_up"');
    expect(completedJson).toContain('"element_id":"fb_down"');
    expect(completedJson).toContain('"type":"text"');
    expect(completedJson).toContain('"size":"tiny"');
    expect(completedJson).toContain('"action":"feedback_up"');
    expect(completedJson).toContain('"action":"feedback_down"');

    const failedJson = JSON.stringify(
      renderRunCard(
        {
          ...initialRunCardState(),
          output: "",
          terminal: { status: "failed", error: "boom" },
        },
        meta,
      ),
    );
    expect(failedJson).not.toContain("fb_up");
    expect(failedJson).not.toContain("fb_down");

    const liveJson = JSON.stringify(renderRunCard(initialRunCardState(), meta));
    expect(liveJson).not.toContain("fb_up");
    expect(liveJson).not.toContain("fb_down");
  });

  test("thumbs-up with auto-closed requirement shows quiet archive summary + Undo button", () => {
    const closedCard = renderRunCard(
      completedState({
        rating: "up",
        closedRequirement: { id: "req-1", title: "完成第一章初稿" },
      }),
      meta,
    );
    const json = JSON.stringify(closedCard);
    expect(json).toContain("已赞 · 已归档「完成第一章初稿」✓");
    expect(json).toContain('"element_id":"fb_undo"');
    expect(json).toContain('"action":"undo_req_close"');
    expect(json).toContain('"requirementId":"req-1"');
    expect(json).not.toContain('"element_id":"fb_up"');

    const undoneJson = JSON.stringify(
      renderRunCard(
        completedState({
          rating: "up",
          closedRequirement: { id: "req-1", title: "完成第一章初稿" },
          undone: true,
        }),
        meta,
      ),
    );
    expect(undoneJson).toContain("已赞 👍 · 已撤销归档");
    expect(undoneJson).not.toContain("fb_undo");
  });

  test("thumbs-down shows optional micro-tags and collapses cleanly once tagged", () => {
    const downCard = renderRunCard(completedState({ rating: "down" }), meta);
    const downJson = JSON.stringify(downCard);
    expect(downJson).toContain("已踩 👎");
    expect(downJson).toContain('"element_id":"fb_tag_inc"');
    expect(downJson).toContain('"element_id":"fb_tag_mis"');
    expect(downJson).toContain('"element_id":"fb_tag_qual"');

    const taggedCard = renderRunCard(
      completedState({
        rating: "down",
        tag: "incomplete",
        reopenedRequirement: { id: "req-1", title: "完成第一章初稿" },
      }),
      meta,
    );
    const taggedJson = JSON.stringify(taggedCard);
    expect(taggedJson).toContain("已踩 · 还没做完 · 已重新打开「完成第一章初稿」");
    expect(taggedJson).not.toContain("fb_tag_inc");
    expect(taggedJson).not.toContain("fb_tag_mis");
    expect(taggedJson).not.toContain("fb_tag_qual");
  });

  test("all feedback footer element_ids respect Feishu 20-char ASCII rule (300301)", () => {
    const legal = /^[a-zA-Z][a-zA-Z0-9_]{0,19}$/;
    const variants: RunCardState[] = [
      completedState(),
      completedState({ rating: "up" }),
      completedState({
        rating: "up",
        closedRequirement: { id: "req-1", title: "超长标题测试一二三四五六七八九十" },
      }),
      completedState({ rating: "down" }),
      completedState({ rating: "down", tag: "misaligned" }),
    ];
    for (const s of variants) {
      const ids: string[] = [];
      collectIds(renderRunCard(s, meta), ids);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        expect(id).toMatch(legal);
      }
    }
  });
});

describe("Lark terminal card feedback callbacks", () => {
  let db: Database;
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lark-fb-action-"));
    db = openBindings("test-agent", dir);
    insertRunCard(db, {
      runId: "run-done-1",
      conversationId: "conv-1",
      larkChatId: "oc_chat_1",
      sourceMessageId: "om_src_1",
    });
    updateRunCard(db, "run-done-1", {
      status: "completed",
      larkMessageId: "om_card_1",
      cardKitId: "ck_1",
      cardSeq: 7,
      accumulated: "已完成",
    });
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function actionLine(
    eventId: string,
    value: Record<string, unknown>,
    chatId = "oc_chat_1",
  ): string {
    return JSON.stringify({
      event_id: eventId,
      operator_id: "ou_user_1",
      chat_id: chatId,
      message_id: "om_card_1",
      action_tag: "button",
      action_value: JSON.stringify(value),
    });
  }

  function baseDeps(overrides: Partial<CardActionDeps> = {}): CardActionDeps {
    return {
      db,
      cancelRun: async () => ({}),
      resolveApproval: async () => ({}),
      resolveAsk: async () => ({}),
      resolveWorkflowHuman: async () => ({}),
      cancelQueuedInput: async () => ({}),
      steerQueuedInput: async () => ({}),
      log: () => {},
      ...overrides,
    };
  }

  test("routes feedback_up, feedback_down, feedback_tag, and undo_req_close on terminal cards", async () => {
    // Terminal cards are excluded from getActiveRunCardByLarkMessage but found by getRunCardByLarkMessage
    expect(getActiveRunCardByLarkMessage(db, "om_card_1")).toBeNull();
    expect(getRunCardByLarkMessage(db, "om_card_1")?.runId).toBe("run-done-1");

    const received: unknown[] = [];
    const reopened: unknown[] = [];
    const deps = baseDeps({
      submitRunFeedback: async (input) => {
        received.push(input);
        return {};
      },
      reopenRequirement: async (input) => {
        reopened.push(input);
        return {};
      },
    });

    expect(
      await handleCardActionLine(
        actionLine("ev-up", { action: "feedback_up", runId: "run-done-1" }),
        deps,
      ),
    ).toBe("feedback-up");
    expect(
      await handleCardActionLine(
        actionLine("ev-down", { action: "feedback_down", runId: "run-done-1" }),
        deps,
      ),
    ).toBe("feedback-down");
    expect(
      await handleCardActionLine(
        actionLine("ev-tag", { action: "feedback_tag", runId: "run-done-1", tag: "incomplete" }),
        deps,
      ),
    ).toBe("feedback-tagged");
    expect(
      await handleCardActionLine(
        actionLine("ev-undo", {
          action: "undo_req_close",
          runId: "run-done-1",
          requirementId: "req-42",
        }),
        deps,
      ),
    ).toBe("req-reopened");

    expect(received).toEqual([
      { runId: "run-done-1", rating: "up" },
      { runId: "run-done-1", rating: "down" },
      { runId: "run-done-1", rating: "down", tag: "incomplete" },
    ]);
    expect(reopened).toEqual([{ runId: "run-done-1", requirementId: "req-42" }]);
  });

  test("enforces chat ownership, operator authorization, and retry release on failure", async () => {
    const deps = baseDeps({
      submitRunFeedback: async () => ({ error: { status: 503 } }),
    });

    // Wrong chat rejected
    expect(
      await handleCardActionLine(
        actionLine("ev-wrong-chat", { action: "feedback_up", runId: "run-done-1" }, "oc_other"),
        deps,
      ),
    ).toBe("rejected");

    // Unauthorized operator rejected
    const deniedDeps = baseDeps({
      authorizeOperator: async () => false,
      submitRunFeedback: async () => ({}),
    });
    expect(
      await handleCardActionLine(
        actionLine("ev-unauth", { action: "feedback_up", runId: "run-done-1" }),
        deniedDeps,
      ),
    ).toBe("unauthorized");

    // Transient backend failure releases eventId so retry is NOT dropped as duplicate
    expect(
      await handleCardActionLine(
        actionLine("ev-retry", { action: "feedback_up", runId: "run-done-1" }),
        deps,
      ),
    ).toBe("feedback-failed");
    const okDeps = baseDeps({ submitRunFeedback: async () => ({}) });
    expect(
      await handleCardActionLine(
        actionLine("ev-retry", { action: "feedback_up", runId: "run-done-1" }),
        okDeps,
      ),
    ).toBe("feedback-up");
  });
});
