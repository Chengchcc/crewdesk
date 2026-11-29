import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  findConversationByTopicKey,
  newestConversationForChat,
  openBindings,
  putConversationBinding,
  rememberTopicKeys,
} from "./bindings-sqlite.js";
import type { LarkMessageEvent } from "./event-parser.js";
import { ingest } from "./ingest.js";
import { parseSlashCommand, SLASH_HELP_TEXT, stripLeadingMentions } from "./slash-commands.js";

const tmpRoots: string[] = [];
const makeDb = () => {
  const root = mkdtempSync(join(tmpdir(), "lark-slash-"));
  tmpRoots.push(root);
  return openBindings("agent-slash", root);
};

const originalFetch = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = originalFetch;
  for (const d of tmpRoots) rmSync(d, { recursive: true, force: true });
});

function mockFetch(responses: Array<{ body: unknown; status?: number }>) {
  let i = 0;
  const seen: Array<{ url: string; method: string; body: string | null }> = [];
  globalThis.fetch = (async (url: string | URL | Request, opts?: RequestInit) => {
    seen.push({
      url: String(url),
      method: opts?.method ?? "GET",
      body: typeof opts?.body === "string" ? opts.body : null,
    });
    const r = responses[i++] ?? { body: {} };
    return new Response(JSON.stringify(r.body), {
      status: r.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return seen;
}

const AGENT_CFG = {
  body: {
    id: "agent-slash",
    name: "TestBot",
    lark: { enabled: true, allowedSenders: ["ou_user"], groupPolicy: "open", requireMention: true },
  },
};

const dmEvent = (over: Partial<LarkMessageEvent> = {}): LarkMessageEvent => ({
  type: "im.message.receive_v1",
  event_id: "evt_1",
  timestamp: "1700000000000",
  id: "evt_1",
  message_id: "om_1",
  create_time: "1700000000000",
  chat_id: "oc_dm",
  chat_type: "p2p",
  message_type: "text",
  sender_id: "ou_user",
  sender_type: "user",
  content: "/new",
  ...over,
});

describe("parseSlashCommand & stripLeadingMentions", () => {
  test("parses /new, /new <prompt>, /clear, /compact, /stop, /run, /help", () => {
    expect(parseSlashCommand("/new")).toEqual({ kind: "new" });
    expect(parseSlashCommand("/clear")).toEqual({ kind: "new" });
    expect(parseSlashCommand("/new 帮我排查 auth")).toEqual({
      kind: "new",
      initialPrompt: "帮我排查 auth",
    });
    expect(parseSlashCommand("/compact")).toEqual({ kind: "compact" });
    expect(parseSlashCommand("/stop")).toEqual({ kind: "stop" });
    expect(parseSlashCommand("/run")).toEqual({ kind: "run_list" });
    expect(parseSlashCommand("/run deploy-prod fix")).toEqual({
      kind: "run",
      workflowId: "deploy-prod",
      prompt: "fix",
    });
    expect(parseSlashCommand("/help")).toEqual({ kind: "help" });
    expect(parseSlashCommand("hello /new")).toBeNull();
    expect(parseSlashCommand("/unknown")).toBeNull();
  });

  test("strips leading Feishu @mention keys and display names in group chats", () => {
    const mentions = [{ key: "@_user_1", name: "TestBot" }];
    expect(stripLeadingMentions("@_user_1 /new", mentions)).toBe("/new");
    expect(stripLeadingMentions("@TestBot  /compact", mentions)).toBe("/compact");
    expect(parseSlashCommand("@TestBot /new 总结一下", mentions)).toEqual({
      kind: "new",
      initialPrompt: "总结一下",
    });
    // Without matching mentions, literal @text is NOT stripped.
    expect(parseSlashCommand("@TestBot /new", [])).toBeNull();
  });
});

describe("ingest slash commands", () => {
  test("DM /new opens a fresh conversation and routes subsequent messages there", async () => {
    const db = makeDb();
    putConversationBinding(db, {
      conversationId: "conv-old",
      larkChatId: "oc_dm",
      chatType: "p2p",
      chatMode: "p2p",
      topicRootMessageId: null,
      createdAt: 1000,
    });

    const replies: string[] = [];
    const bound: string[] = [];
    mockFetch([AGENT_CFG, { body: { conversationId: "conv-new" } }]);

    const res = await ingest(dmEvent({ event_id: "e_new", message_id: "m_new", content: "/new" }), {
      db,
      selfAgentId: "agent-slash",
      selfAgentName: "TestBot",
      botDisplayName: "TestBot",
      backendUrl: "http://localhost",
      backendAuthToken: null,
      profile: "test",
      onNewBinding: (cid) => bound.push(cid),
      onCommandReply: async (_chat, text) => {
        replies.push(text);
      },
    });

    expect(res.action).toBe("consumed");
    expect(res.conversationId).toBe("conv-new");
    expect(bound).toEqual(["conv-new"]);
    expect(replies).toEqual(["已开启新的对话。"]);
    expect(newestConversationForChat(db, "oc_dm")).toBe("conv-new");
  });

  test("DM /new <prompt> creates a fresh conversation and posts the prompt immediately", async () => {
    const db = makeDb();
    const seen = mockFetch([
      AGENT_CFG,
      { body: { conversationId: "conv-fresh" } },
      { body: { seq: 1, triggeredRuns: [{ agentId: "agent-slash", runId: "run-fresh" }] } },
    ]);
    const triggered: Array<{ runId: string; convId: string }> = [];

    const res = await ingest(
      dmEvent({ event_id: "e_newp", message_id: "m_newp", content: "/new 看看日志" }),
      {
        db,
        selfAgentId: "agent-slash",
        selfAgentName: "TestBot",
        botDisplayName: "TestBot",
        backendUrl: "http://localhost",
        backendAuthToken: null,
        profile: "test",
        onTriggeredRun: (runId, convId) => triggered.push({ runId, convId }),
      },
    );

    expect(res.action).toBe("consumed");
    expect(res.conversationId).toBe("conv-fresh");
    expect(res.triggered).toBe(true);
    expect(triggered).toEqual([{ runId: "run-fresh", convId: "conv-fresh" }]);
    const postCall = seen.find((r) => r.url.includes("/conversations/conv-fresh/messages"));
    expect(postCall?.body).toContain("看看日志");
  });

  test("group @Bot /new inside a topic rebinds the topic to the new conversation", async () => {
    const db = makeDb();
    putConversationBinding(db, {
      conversationId: "conv-topic-old",
      larkChatId: "oc_grp",
      chatType: "group",
      chatMode: "topic",
      topicRootMessageId: "om_root",
      createdAt: 1000,
    });
    rememberTopicKeys(db, "oc_grp", "conv-topic-old", ["omt_1", "om_root"], 1000);

    const rebinds: Array<{ oldId: string; newId: string }> = [];
    const replies: string[] = [];
    mockFetch([AGENT_CFG, { body: { conversationId: "conv-topic-new" } }]);

    const res = await ingest(
      dmEvent({
        event_id: "e_gnew",
        message_id: "m_gnew",
        chat_id: "oc_grp",
        chat_type: "group",
        thread_id: "omt_1",
        root_id: "om_root",
        mentions: [{ id: "ou_bot", key: "@_user_1", name: "TestBot" }],
        content: "@TestBot /clear",
      }),
      {
        db,
        selfAgentId: "agent-slash",
        selfAgentName: "TestBot",
        botDisplayName: "TestBot",
        backendUrl: "http://localhost",
        backendAuthToken: null,
        profile: "test",
        onRebindBinding: (oldId, newId) => rebinds.push({ oldId, newId }),
        onCommandReply: async (_chat, text) => {
          replies.push(text);
        },
      },
    );

    expect(res.action).toBe("consumed");
    expect(rebinds).toEqual([{ oldId: "conv-topic-old", newId: "conv-topic-new" }]);
    expect(findConversationByTopicKey(db, "oc_grp", "omt_1")).toBe("conv-topic-new");
    expect(replies).toEqual(["已开启新的对话。"]);
  });

  test("/compact posts to /compact and surfaces 501 guidance cleanly; /help prints guide", async () => {
    const db = makeDb();
    putConversationBinding(db, {
      conversationId: "conv-c1",
      larkChatId: "oc_dm",
      chatType: "p2p",
      chatMode: "p2p",
      topicRootMessageId: null,
      createdAt: 1000,
    });

    const replies: string[] = [];
    mockFetch([
      AGENT_CFG,
      { status: 501, body: { error: "not configured" } },
      AGENT_CFG,
      { status: 200, body: { ok: true } },
      AGENT_CFG,
    ]);

    const ctx = {
      db,
      selfAgentId: "agent-slash",
      selfAgentName: "TestBot",
      botDisplayName: "TestBot",
      backendUrl: "http://localhost",
      backendAuthToken: null,
      profile: "test",
      onCommandReply: async (_chat: string, text: string) => {
        replies.push(text);
      },
    };

    await ingest(dmEvent({ event_id: "e_c1", message_id: "m_c1", content: "/compact" }), ctx);
    await ingest(dmEvent({ event_id: "e_c2", message_id: "m_c2", content: "/compact" }), ctx);
    await ingest(dmEvent({ event_id: "e_h1", message_id: "m_h1", content: "/help" }), ctx);

    expect(replies[0]).toContain("BACKEND_SUMMARY_MODEL");
    expect(replies[1]).toContain("已压缩");
    expect(replies[2]).toBe(SLASH_HELP_TEXT);
  });
});
