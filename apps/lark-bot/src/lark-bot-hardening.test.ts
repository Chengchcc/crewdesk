import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AhpClientLike } from "@chengchenccc/ahp-client";
import type { CardActionEvent, CommentEvent, FetchedComment } from "@larksuite/channel";
import type { ChatState } from "@microsoft/agent-host-protocol";
import type { AhpTransport } from "@microsoft/agent-host-protocol/client";
import { deliverChatState } from "./ahp-delivery.js";
import { watchConversationOverAhp } from "./ahp-watcher.js";
import {
  decideAccessRequest,
  findConversationByComment,
  forgetConversationBinding,
  getCommentBinding,
  isApprovedAccessRequester,
  listBoundChats,
  openBindings,
  putCommentBinding,
  putConversationBinding,
  putProposalCard,
  putWorkflowCard,
  recordAccessRequest,
} from "./bindings-sqlite.js";
import { toCardActionLine, toCommentTrigger } from "./channel-adapters.js";
import { ackCommentProcessing } from "./comment-ack.js";
import { parseApprovalAnswer } from "./comment-approval.js";
import { commentBodyOf, commentReplyTextOf } from "./comment-body.js";
import { commentChatId } from "./comment-scope.js";
import { subscribeDocEvents } from "./doc-subscription.js";
import { fetchLarkImage } from "./image-fetch.js";
import { authorizeChatActor, resolveGroupPolicy } from "./inbound-policy.js";
import { ingestComment } from "./ingest-comment.js";
import type { TokenProvider } from "./lark-api.js";
import { normalizeForLarkMarkdown } from "./markdown-normalizer.js";
import { MergeHold } from "./merge-hold.js";
import {
  type CardActionDeps,
  handleCardActionLine,
  parseCardActionLine,
} from "./run-card/card-actions.js";
import { createCardFlushController } from "./run-card/card-flush.js";
import { createCardKitClient } from "./run-card/card-kit.js";
import { renderAskCard, renderTodoPlan } from "./run-card/card-renderer.js";
import { cardStateFromChatTurn, initialRunCardState } from "./run-card/card-state.js";
import { cancelledCardJson } from "./run-card/queued-card.js";
import { renderWorkflowCard } from "./run-card/workflow-card.js";
import { sendImageIntoTopic } from "./topic-send.js";

const tmpRoots: string[] = [];
const makeDb = (agent = "agent-hardening") => {
  const root = mkdtempSync(join(tmpdir(), "lark-bot-hardening-"));
  tmpRoots.push(root);
  return openBindings(agent, root);
};

afterAll(() => {
  for (const d of tmpRoots) rmSync(d, { recursive: true, force: true });
});

describe("card-actions security & invariants", () => {
  test("form_value keys cannot overwrite outer envelope operator_id / chat_id / message_id", () => {
    const line = JSON.stringify({
      event_id: "evt-outer",
      operator_id: "ou_attacker",
      chat_id: "oc_real",
      message_id: "om_real",
      action_tag: "form_submit",
      action_value: JSON.stringify({ action: "answer_ask", runId: "r1", callId: "c1" }),
      form_value: {
        answer: "hello",
        operator_id: "ou_owner_spoofed",
        chat_id: "oc_spoofed",
        message_id: "om_spoofed",
      },
    });
    const parsed = parseCardActionLine(line);
    expect(parsed?.operatorId).toBe("ou_attacker");
    expect(parsed?.chatId).toBe("oc_real");
    expect(parsed?.messageId).toBe("om_real");
    expect(parsed?.formValue?.answer).toBe("hello");
  });

  test("workflow_human rejects forged cards without a matching workflow_card row and enforces operator auth", async () => {
    const db = makeDb();
    let resolved = 0;
    const baseDeps: CardActionDeps = {
      db,
      authorizeOperator: async ({ operatorId }) => operatorId === "ou_owner",
      cancelRun: async () => ({}),
      resolveApproval: async () => ({}),
      resolveAsk: async () => ({}),
      resolveWorkflowHuman: async () => {
        resolved += 1;
        return {};
      },
      cancelQueuedInput: async () => ({}),
      steerQueuedInput: async () => ({}),
      log: () => {},
    };
    const mkLine = (eventId: string, operatorId: string, msgId: string) =>
      JSON.stringify({
        event_id: eventId,
        operator_id: operatorId,
        chat_id: "oc_wf",
        message_id: msgId,
        action_tag: "button",
        action_value: JSON.stringify({
          action: "workflow_human",
          executionId: "exec-1",
          nodeId: "node-1",
          approved: true,
        }),
      });

    // Denied operator rejected before touching DB or backend
    expect(await handleCardActionLine(mkLine("e-unauth", "ou_stranger", "om_wf"), baseDeps)).toBe(
      "unauthorized",
    );
    // Authorized operator but no matching workflow_card row -> rejected
    expect(await handleCardActionLine(mkLine("e-forged", "ou_owner", "om_wf"), baseDeps)).toBe(
      "rejected",
    );
    expect(resolved).toBe(0);

    // Persisted workflow card matching chat+execution -> succeeds
    putWorkflowCard(db, {
      larkMessageId: "om_wf",
      larkChatId: "oc_wf",
      executionId: "exec-1",
    });
    expect(await handleCardActionLine(mkLine("e-valid", "ou_owner", "om_wf"), baseDeps)).toBe(
      "workflow-human-resolved",
    );
    expect(resolved).toBe(1);

    // Structured answer payload (e.g. select enum from workflow notice card) forwards answer+label+messageId.
    let receivedAnswer: Record<string, unknown> | undefined;
    let receivedLabel: string | undefined;
    let receivedMsgId: string | undefined;
    const structuredDeps: CardActionDeps = {
      ...baseDeps,
      resolveWorkflowHuman: async (_execId, _nodeId, _approved, opts) => {
        receivedAnswer = opts?.answer;
        receivedLabel = opts?.label;
        receivedMsgId = opts?.messageId;
        return {};
      },
    };
    const structuredLine = JSON.stringify({
      event_id: "e-structured",
      operator_id: "ou_owner",
      chat_id: "oc_wf",
      message_id: "om_wf",
      action_tag: "button",
      action_value: JSON.stringify({
        action: "workflow_human",
        executionId: "exec-1",
        nodeId: "author_review",
        answer: { answers: [{ id: "decision", selectedValues: ["approve"] }] },
        label: "approve",
      }),
    });
    expect(await handleCardActionLine(structuredLine, structuredDeps)).toBe(
      "workflow-human-resolved",
    );

    // ADR 0086: workflow_handoff & workflow_replay enforce the same workflow_card ownership boundary.
    const handed: Array<{ executionId: string; nodeId: string; messageId?: string }> = [];
    const replayed: Array<{ executionId: string; fromNodeId: string; messageId?: string }> = [];
    const adr86Deps: CardActionDeps = {
      ...baseDeps,
      handoffWorkflowHuman: async (executionId, nodeId, opts) => {
        handed.push({ executionId, nodeId, messageId: opts?.messageId });
        return {};
      },
      replayWorkflowNode: async (executionId, fromNodeId, opts) => {
        replayed.push({ executionId, fromNodeId, messageId: opts?.messageId });
        return { newExecutionId: "exec-new-1" };
      },
    };
    const mkAdr86Line = (eventId: string, msgId: string, payload: Record<string, unknown>) =>
      JSON.stringify({
        event_id: eventId,
        operator_id: "ou_owner",
        chat_id: "oc_wf",
        message_id: msgId,
        action_tag: "button",
        action_value: JSON.stringify(payload),
      });

    expect(
      await handleCardActionLine(
        mkAdr86Line("e-ho-forged", "om_other", {
          action: "workflow_handoff",
          executionId: "exec-1",
          nodeId: "author_review",
        }),
        adr86Deps,
      ),
    ).toBe("rejected");
    expect(
      await handleCardActionLine(
        mkAdr86Line("e-ho-ok", "om_wf", {
          action: "workflow_handoff",
          executionId: "exec-1",
          nodeId: "author_review",
        }),
        adr86Deps,
      ),
    ).toBe("workflow-handed-off");
    expect(handed).toEqual([
      { executionId: "exec-1", nodeId: "author_review", messageId: "om_wf" },
    ]);

    expect(
      await handleCardActionLine(
        mkAdr86Line("e-rp-forged", "om_other", {
          action: "workflow_replay",
          executionId: "exec-1",
          fromNodeId: "draft",
        }),
        adr86Deps,
      ),
    ).toBe("rejected");
    expect(
      await handleCardActionLine(
        mkAdr86Line("e-rp-ok", "om_wf", {
          action: "workflow_replay",
          executionId: "exec-1",
          fromNodeId: "draft",
        }),
        adr86Deps,
      ),
    ).toBe("workflow-replayed");
    expect(replayed).toEqual([{ executionId: "exec-1", fromNodeId: "draft", messageId: "om_wf" }]);
    expect(receivedAnswer).toEqual({
      answers: [{ id: "decision", selectedValues: ["approve"] }],
    });
    expect(receivedLabel).toBe("approve");
    expect(receivedMsgId).toBe("om_wf");
  });

  test("proposal_decision rejects forged cards without a matching proposal_card row and enforces operator auth", async () => {
    const db = makeDb();
    const decisions: Array<[string, string]> = [];
    const baseDeps: CardActionDeps = {
      db,
      authorizeOperator: async ({ operatorId }) => operatorId === "ou_owner",
      cancelRun: async () => ({}),
      resolveApproval: async () => ({}),
      resolveAsk: async () => ({}),
      resolveWorkflowHuman: async () => ({}),
      resolveProposal: async (proposalId, decision) => {
        decisions.push([proposalId, decision]);
        return {};
      },
      cancelQueuedInput: async () => ({}),
      steerQueuedInput: async () => ({}),
      log: () => {},
    };
    const mkLine = (
      eventId: string,
      operatorId: string,
      msgId: string,
      decision: "adopted" | "discarded",
    ) =>
      JSON.stringify({
        event_id: eventId,
        operator_id: operatorId,
        chat_id: "oc_prop",
        message_id: msgId,
        action_tag: "button",
        action_value: JSON.stringify({
          action: "proposal_decision",
          proposalId: "prop-1",
          decision,
        }),
      });

    expect(
      await handleCardActionLine(mkLine("e-p-unauth", "ou_stranger", "om_p1", "adopted"), baseDeps),
    ).toBe("unauthorized");
    expect(
      await handleCardActionLine(mkLine("e-p-forged", "ou_owner", "om_p1", "adopted"), baseDeps),
    ).toBe("rejected");
    expect(decisions).toEqual([]);

    putProposalCard(db, {
      proposalId: "prop-1",
      larkMessageId: "om_p1",
      larkChatId: "oc_prop",
      cardKitId: "ck-1",
    });
    expect(
      await handleCardActionLine(mkLine("e-p-ok", "ou_owner", "om_p1", "adopted"), baseDeps),
    ).toBe("proposal-adopted");
    expect(decisions).toEqual([["prop-1", "adopted"]]);
  });

  test("valid reject click returns 'denied' and transient failure releases eventId for retry", async () => {
    const db = makeDb();
    db.exec(
      "INSERT INTO run_card (run_id, conversation_id, lark_chat_id, lark_message_id, status, created_at, updated_at) VALUES ('run-deny', 'c1', 'oc_1', 'om_card_1', 'waiting', 1, 1)",
    );
    let failOnce = true;
    const deps: CardActionDeps = {
      db,
      cancelRun: async () => ({}),
      resolveApproval: async () => {
        if (failOnce) {
          failOnce = false;
          return { error: "transient 503" };
        }
        return {};
      },
      resolveAsk: async () => ({}),
      resolveWorkflowHuman: async () => ({}),
      cancelQueuedInput: async () => ({}),
      steerQueuedInput: async () => ({}),
      log: () => {},
    };
    const line = JSON.stringify({
      event_id: "evt-deny-retry",
      operator_id: "ou_owner",
      chat_id: "oc_1",
      message_id: "om_card_1",
      action_tag: "button",
      action_value: JSON.stringify({ action: "reject", runId: "run-deny", callId: "call-1" }),
    });
    expect(await handleCardActionLine(line, deps)).toBe("approval-failed");
    // Same event_id retried by Feishu after transient backend failure must succeed (not "duplicate")
    expect(await handleCardActionLine(line, deps)).toBe("denied");
  });
});

describe("inbound policy & privilege escalation hardening", () => {
  test("resolveGroupPolicy inherits cfg.groupPolicy when per-chat entry omits policy", () => {
    const cfg = {
      allowedSenders: ["ou_owner"],
      groupPolicy: "allowlist" as const,
      groups: { oc_in_use: { requireMention: false } },
    };
    expect(resolveGroupPolicy(cfg, "oc_in_use")).toEqual({
      policy: "allowlist",
      allowFrom: ["ou_owner"],
    });
    expect(
      authorizeChatActor({
        cfg,
        chatId: "oc_in_use",
        chatType: "group",
        operatorId: "ou_stranger",
        chatInUse: true,
      }),
    ).toBe(false);
    expect(
      authorizeChatActor({
        cfg,
        chatId: "oc_in_use",
        chatType: "group",
        operatorId: "ou_owner",
        chatInUse: true,
      }),
    ).toBe(true);
  });

  test("isApprovedAccessRequester marks /approve-d users so they do not inherit owner authority", () => {
    const db = makeDb();
    expect(isApprovedAccessRequester(db, "ou_owner")).toBe(false);
    recordAccessRequest(db, {
      openId: "ou_guest",
      chatId: "oc_dm_guest",
      displayName: "Guest",
      now: 1,
    });
    expect(isApprovedAccessRequester(db, "ou_guest")).toBe(false);
    decideAccessRequest(db, { openId: "ou_guest", approve: true, decidedBy: "ou_owner", now: 2 });
    expect(isApprovedAccessRequester(db, "ou_guest")).toBe(true);
  });
});

describe("AHP watcher & delivery hardening", () => {
  test("carriesTurn checks activeTurn (no subscribe RPC storm), attaches before initialize, and shuts down on error", async () => {
    const db = makeDb();
    const callOrder: string[] = [];
    let subscribeCalls = 0;
    let shutdownCalls = 0;

    const initialState: ChatState = {
      turns: [],
      activeTurn: { id: "turn-live", responseParts: [] },
    } as unknown as ChatState;

    const fakeClient: AhpClientLike = {
      connect: () => {
        callOrder.push("connect");
      },
      attachSubscription: () => {
        callOrder.push("attachSubscription");
        return (async function* () {
          yield {
            type: "action" as const,
            params: {
              channel: "chat://conv-1",
              action: {
                type: "chat/responsePart",
                turnId: "turn-live",
                part: { kind: "markdown", content: "hello" },
              },
            },
          };
        })();
      },
      initialize: async () => {
        callOrder.push("initialize");
        return {
          snapshots: [{ resource: "chat://conv-1", state: initialState }],
        } as Awaited<ReturnType<AhpClientLike["initialize"]>>;
      },
      subscribe: async () => {
        subscribeCalls += 1;
        return {
          result: { snapshot: { state: initialState } },
          subscription: { close: async () => {} },
        } as Awaited<ReturnType<AhpClientLike["subscribe"]>>;
      },
      shutdown: async () => {
        shutdownCalls += 1;
      },
    };

    const handle = watchConversationOverAhp("conv-1", "oc_1", {
      db,
      backendUrl: "http://localhost:3999",
      backendAuthToken: null,
      reconnectDelayMs: 5_000,
      fetchTicket: async () => ({ ticket: "t1", wsBase: "ws://localhost:3999" }),
      transportFactory: () => ({}) as AhpTransport,
      clientFactory: () => fakeClient,
      onSend: async () => {},
    });

    await Bun.sleep(60);
    handle.close();
    await Bun.sleep(20);

    expect(callOrder.slice(0, 3)).toEqual(["connect", "attachSubscription", "initialize"]);
    expect(subscribeCalls).toBe(0);
    expect(shutdownCalls).toBeGreaterThanOrEqual(1);
  });

  test("handleContinuity rebinds comment_binding and passes newConversationId to sendTextOnly", async () => {
    const db = makeDb();
    const chatId = commentChatId("doc_tok", "c_1");
    putConversationBinding(db, {
      conversationId: "old-conv",
      larkChatId: chatId,
      chatType: "p2p",
      chatMode: null,
      topicRootMessageId: null,
      createdAt: 1,
    });
    putCommentBinding(db, {
      conversationId: "old-conv",
      fileToken: "doc_tok",
      fileType: "docx",
      commentId: "c_1",
      createdAt: 1,
    });
    const notices: Array<{ chatId: string; convId?: string }> = [];
    const state = {
      turns: [
        {
          id: "t1",
          state: "complete",
          responseParts: [
            {
              kind: "systemNotification",
              _meta: { newConversationId: "new-conv" },
            },
          ],
        },
      ],
    } as unknown as ChatState;

    await deliverChatState(
      state,
      { conversationId: "old-conv", larkChatId: chatId },
      {
        db,
        onSend: async () => {},
        sendTextOnly: async (cid, _text, convId) => {
          notices.push({ chatId: cid, convId });
        },
      },
    );

    expect(getCommentBinding(db, "old-conv")).toBeNull();
    expect(getCommentBinding(db, "new-conv")?.commentId).toBe("c_1");
    expect(notices).toEqual([{ chatId, convId: "new-conv" }]);
  });
});

describe("cards, flush, renderer, and markdown hardening", () => {
  test("CardKitClient returns CardKitErr on fetch throws and non-JSON HTTP 403", async () => {
    const origFetch = globalThis.fetch;
    const tokens: TokenProvider = {
      getToken: async () => "tok",
      invalidate: () => {},
      getBaseUrl: () => "https://open.feishu.cn",
    };
    const client = createCardKitClient(tokens);
    try {
      globalThis.fetch = (async () => {
        throw new Error("socket reset");
      }) as unknown as typeof fetch;
      const netErr = await client.createCard({});
      expect(netErr.ok).toBe(false);
      if (!netErr.ok) expect(netErr.retryable).toBe(true);

      globalThis.fetch = (async () =>
        new Response("<html>403 Forbidden</html>", { status: 403 })) as unknown as typeof fetch;
      const httpErr = await client.updateCard("card-1", {}, 1);
      expect(httpErr.ok).toBe(false);
      if (!httpErr.ok) expect(httpErr.retryable).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("createCardFlushController blocks concurrent flushes during finish()", async () => {
    let active = 0;
    let maxConcurrent = 0;
    const ctrl = createCardFlushController(async () => {
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      await Bun.sleep(25);
      active -= 1;
    });
    ctrl.request();
    const finishing = ctrl.finish();
    ctrl.request();
    await finishing;
    expect(maxConcurrent).toBe(1);
  });

  test("cardStateFromChatTurn keeps streaming/auth-required tools active instead of failing them", () => {
    const chat = {
      turns: [],
      activeTurn: {
        id: "r1",
        responseParts: [
          {
            kind: "toolCall",
            toolCall: { toolName: "bash", status: "streaming", intention: "Running tests" },
          },
        ],
      },
    } as unknown as ChatState;
    const projected = cardStateFromChatTurn(chat, "r1", 100);
    expect(projected?.activeTool?.label).toBe("Running tests");
    expect(projected?.completedTools).toEqual([]);
  });

  test("renderAskCard uses dynamic code fence against backtick breakout; renderTodoPlan does not double-count cancelled", () => {
    const state = {
      ...initialRunCardState(),
      waiting: "approval" as const,
      pendingAction: {
        callId: "c1",
        kind: "approval" as const,
        toolName: "bash",
        prompt: "echo ```\nSPOOFED MARKDOWN\n```",
        options: [],
        allowFreeText: false,
        questionId: "",
      },
    };
    const card = renderAskCard(state, { runId: "r1", startedAt: 0, webUrl: null });
    const body = card.body as { elements: Array<{ content?: string }> };
    const md = body.elements[0]?.content ?? "";
    expect(md).toContain("````\necho ```");

    const todoPlan = renderTodoPlan({
      ...initialRunCardState(),
      terminal: { status: "completed", error: null },
      todos: [
        { id: "1", text: "done 1", status: "done" },
        { id: "2", text: "cancelled 1", status: "cancelled" },
      ],
    });
    expect(todoPlan?.lines.some((l) => l.includes("还有"))).toBe(false);
  });

  test("workflow waiting_human omits streaming_mode; cancelledCardJson has no buttons; markdown closes fence after truncation", () => {
    const wf = renderWorkflowCard({
      workflowId: "wf1",
      status: "waiting_human",
      executionId: "e1",
      waitingNodeId: "n1",
      nodes: [],
    });
    expect((wf.config as Record<string, unknown>).streaming_mode).toBeUndefined();

    const cancelled = cancelledCardJson("已取消");
    const elems = (cancelled.body as { elements: Array<{ tag: string }> }).elements;
    expect(elems.every((e) => e.tag !== "button")).toBe(true);

    const longCode = `\`\`\`ts\n${Array.from({ length: 260 }, () => "a".repeat(60)).join("\n")}\n\`\`\``;
    const normalized = normalizeForLarkMarkdown(longCode);
    expect(normalized.truncated).toBe(true);
    expect((normalized.markdown.match(/^```/gm) ?? []).length % 2).toBe(0);
  });
});

describe("comment surface, docs, image I/O, and MergeHold hardening", () => {
  test("commentReplyTextOf omits inline quote prefix for approval matching and commentBodyOf skips empty mention", () => {
    const inlineApproval = {
      quote: "selected text",
      replies: [
        {
          reply_id: "r1",
          content: { elements: [{ type: "text_run", text_run: { text: "允许" } }] },
        },
      ],
    } as unknown as FetchedComment;
    expect(parseApprovalAnswer(commentReplyTextOf(inlineApproval, "r1"))).toBe("allow");

    const mentionOnly = {
      quote: "selected text",
      replies: [{ reply_id: "r2", content: { elements: [{ type: "person" }] } }],
    } as unknown as FetchedComment;
    expect(commentBodyOf(mentionOnly, "r2")).toBe("");
  });

  test("ackCommentProcessing respects false return from SDK addReaction", async () => {
    const ok = await ackCommentProcessing(
      {
        addReaction: async () => false,
        removeReaction: async () => true,
      },
      { fileToken: "doc1", fileType: "docx" },
      "reply1",
    );
    expect(ok).toBe(false);
  });

  test("subscribeDocEvents rejects HTTP 200 Feishu business error code and retries once on 99991663", async () => {
    const origFetch = globalThis.fetch;
    let invalidations = 0;
    const provider: TokenProvider = {
      getToken: async () => "tok",
      invalidate: () => {
        invalidations += 1;
      },
      getBaseUrl: () => "https://open.feishu.cn",
    };
    try {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ code: 1061004, msg: "no permission" }), {
          status: 200,
        })) as unknown as typeof fetch;
      const bizErr = await subscribeDocEvents(provider, "doc1", "docx");
      expect(bizErr.ok).toBe(false);

      let calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        return new Response(JSON.stringify({ code: calls === 1 ? 99991663 : 0 }), { status: 200 });
      }) as unknown as typeof fetch;
      const recovered = await subscribeDocEvents(provider, "doc1", "docx");
      expect(recovered.ok).toBe(true);
      expect(invalidations).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("channel-adapters rejects empty comment operatorOpenId and differentiates card actions by value", () => {
    const noOp = toCommentTrigger({
      fileToken: "doc1",
      fileType: "docx",
      commentId: "c1",
      operator: { openId: "" },
      mentionedBot: true,
    } as unknown as CommentEvent);
    expect(noOp).toBeNull();

    const lineA = toCardActionLine({
      messageId: "om_1",
      chatId: "oc_1",
      operator: { openId: "ou_1" },
      action: { tag: "button", value: { action: "approve", runId: "r1", callId: "call-A" } },
    } as unknown as CardActionEvent);
    const lineB = toCardActionLine({
      messageId: "om_1",
      chatId: "oc_1",
      operator: { openId: "ou_1" },
      action: { tag: "button", value: { action: "approve", runId: "r1", callId: "call-B" } },
    } as unknown as CardActionEvent);
    expect(parseCardActionLine(lineA)?.eventId).not.toBe(parseCardActionLine(lineB)?.eventId);
  });

  test("ingestComment concurrent first-comment race creates only one bound conversation; listBoundChats filters comments", async () => {
    const db = makeDb();
    let created = 0;
    const postedTo: string[] = [];
    const baseTrigger = {
      fileToken: "doc_race",
      fileType: "docx",
      commentId: "c_race",
      operatorOpenId: "ou_owner",
      mentionedBot: true,
      fromAgent: false,
    };
    const deps = {
      db,
      createConversation: async () => {
        created += 1;
        await Bun.sleep(10);
        return `conv-${created}`;
      },
      postMessage: async ({ conversationId }: { conversationId: string }) => {
        postedTo.push(conversationId);
        return { runId: "run-1" };
      },
    };
    await Promise.all([
      ingestComment({ ...baseTrigger, replyId: "r1", eventId: "e1" }, "first", deps),
      ingestComment({ ...baseTrigger, replyId: "r2", eventId: "e2" }, "second", deps),
    ]);
    const winner = findConversationByComment(db, "doc_race", "c_race");
    expect(winner).not.toBeNull();
    expect(postedTo).toEqual([winner!, winner!]);
    expect(listBoundChats(db)).toEqual([]);

    forgetConversationBinding(db, winner!);
    expect(findConversationByComment(db, "doc_race", "c_race")).toBeNull();
  });

  test("listBoundChats includes conversationIds newest-first alongside chatName", () => {
    const db = makeDb();
    putConversationBinding(db, {
      conversationId: "conv-older",
      larkChatId: "oc_grp_1",
      chatType: "group",
      chatMode: "group",
      topicRootMessageId: null,
      createdAt: 100,
    });
    putConversationBinding(db, {
      conversationId: "conv-newer",
      larkChatId: "oc_grp_1",
      chatType: "group",
      chatMode: "group",
      topicRootMessageId: null,
      createdAt: 200,
    });
    const chats = listBoundChats(db, (id) => (id === "oc_grp_1" ? "oma test" : null));
    expect(chats).toEqual([
      {
        chatId: "oc_grp_1",
        chatType: "group",
        chatMode: "group",
        conversations: 2,
        conversationIds: ["conv-newer", "conv-older"],
        topicRootMessageId: null,
        chatName: "oma test",
      },
    ]);
  });

  test("sendImageIntoTopic supports p2p DMs without topic root and avoids uploading when group lacks root", async () => {
    const db = makeDb();
    putConversationBinding(db, {
      conversationId: "conv-dm",
      larkChatId: "oc_dm",
      chatType: "p2p",
      chatMode: "p2p",
      topicRootMessageId: null,
      createdAt: 1,
    });
    putConversationBinding(db, {
      conversationId: "conv-group-noroot",
      larkChatId: "oc_grp",
      chatType: "group",
      chatMode: "topic",
      topicRootMessageId: null,
      createdAt: 2,
    });

    const origFetch = globalThis.fetch;
    const urls: string[] = [];
    const provider: TokenProvider = {
      getToken: async () => "tok",
      invalidate: () => {},
      getBaseUrl: () => "https://open.feishu.cn",
    };
    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const u = String(input);
        urls.push(u);
        if (u.includes("/im/v1/images")) {
          return new Response(JSON.stringify({ code: 0, data: { image_key: "img_k1" } }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ code: 0, data: { message_id: "om_img_1" } }), {
          status: 200,
        });
      }) as unknown as typeof fetch;

      // Group without topic root must fail BEFORE calling /im/v1/images
      const grpRes = await sendImageIntoTopic({
        db,
        provider,
        chatId: "oc_grp",
        conversationId: "conv-group-noroot",
        bytes: Buffer.from("png"),
        filename: "a.png",
        mediaType: "image/png",
      });
      expect(grpRes.ok).toBe(false);
      expect(urls).toEqual([]);

      // DM uploads and sends flat via /im/v1/messages?receive_id_type=chat_id
      const dmRes = await sendImageIntoTopic({
        db,
        provider,
        chatId: "oc_dm",
        conversationId: "conv-dm",
        bytes: Buffer.from("png"),
        filename: "a.png",
        mediaType: "image/png",
      });
      expect(dmRes.ok).toBe(true);
      expect(urls.some((u) => u.includes("receive_id_type=chat_id"))).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("fetchLarkImage rejects oversized Content-Length and retries once on 401", async () => {
    const origFetch = globalThis.fetch;
    let invalidations = 0;
    const provider: TokenProvider = {
      getToken: async () => "tok",
      invalidate: () => {
        invalidations += 1;
      },
      getBaseUrl: () => "https://open.feishu.cn",
    };
    try {
      globalThis.fetch = (async () =>
        new Response("tiny", {
          status: 200,
          headers: { "content-type": "image/png", "content-length": String(10 * 1024 * 1024) },
        })) as unknown as typeof fetch;
      expect(await fetchLarkImage(provider, "om_1", "img_1")).toBeNull();

      let calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        if (calls === 1) return new Response("unauthorized", { status: 401 });
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }) as unknown as typeof fetch;
      const img = await fetchLarkImage(provider, "om_1", "img_1");
      expect(img?.mediaType).toBe("image/png");
      expect(invalidations).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("MergeHold deduplicates redeliveries via dedupKey", async () => {
    const flushed: Array<readonly { id: string; text: string }[]> = [];
    const mh = new MergeHold<{ id: string; text: string }>({
      maxHoldMs: 5_000,
      dedupKey: (x) => x.id,
      onFlush: (batch) => {
        flushed.push(batch);
      },
    });
    mh.hold("c1:u1");
    mh.add("c1:u1", { id: "m1", text: "first" });
    mh.add("c1:u1", { id: "m1", text: "first" });
    mh.add("c1:u1", { id: "m2", text: "second" });
    await mh.release("c1:u1");
    expect(flushed).toHaveLength(1);
    expect(flushed[0]?.map((x) => x.id)).toEqual(["m1", "m2"]);
  });
});
