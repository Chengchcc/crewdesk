import { describe, expect, test } from "bun:test";
import {
  boundChatsFromSurfaces,
  boundChatsOf,
  conversationLarkChatMap,
  patchGroupReplyMode,
} from "./queries";

describe("boundChatsOf", () => {
  test("reads the bot's chat mirror out of the runtime view", () => {
    const chats = boundChatsOf({
      surfaces: {
        lark: {
          chats: [
            {
              chatId: "oc_a",
              chatName: "oma test",
              chatType: "group",
              chatMode: "group",
              conversations: 2,
              conversationIds: ["conv_1", "conv_2"],
              topicRootMessageId: null,
            },
          ],
        },
      },
    });
    expect(chats).toHaveLength(1);
    expect(chats[0]?.chatId).toBe("oc_a");
    expect(chats[0]?.chatName).toBe("oma test");
    expect(chats[0]?.conversations).toBe(2);
    expect(chats[0]?.conversationIds).toEqual(["conv_1", "conv_2"]);
  });

  test("a missing/malformed payload reads as no chats, not a crash", () => {
    expect(boundChatsOf(undefined)).toEqual([]);
    expect(boundChatsOf({})).toEqual([]);
    expect(boundChatsOf({ surfaces: {} })).toEqual([]);
    expect(boundChatsOf({ surfaces: { lark: {} } })).toEqual([]);
    expect(boundChatsOf({ surfaces: { lark: { chats: "nope" } } })).toEqual([]);
    // Rows without a chat id are dropped: rendering an empty key would put an
    // unaddressable chat on the page.
    expect(boundChatsOf({ surfaces: { lark: { chats: [{}, { chatId: "" }, null] } } })).toEqual([]);
  });
});

describe("boundChatsFromSurfaces & conversationLarkChatMap", () => {
  test("indexes every bound conversation to its Lark group display name", () => {
    const surfaces = [
      {
        agentId: "default",
        agentName: "Personal Agent",
        surface: "lark",
        chats: [
          {
            chatId: "oc_novel",
            chatName: "oma test",
            chatType: "group",
            chatMode: "group",
            conversations: 1,
            conversationIds: ["conv_novel"],
            topicRootMessageId: null,
          },
          {
            chatId: "oc_dm",
            chatName: null,
            chatType: "p2p",
            chatMode: "p2p",
            conversations: 1,
            conversationIds: ["conv_dm"],
            topicRootMessageId: null,
          },
        ],
      },
    ];
    expect(boundChatsFromSurfaces(surfaces)).toHaveLength(2);
    const map = conversationLarkChatMap(surfaces);
    expect(map.get("conv_novel")?.chatName).toBe("oma test");
    expect(map.get("conv_novel")?.chatId).toBe("oc_novel");
    expect(map.get("conv_dm")?.chatType).toBe("p2p");
    expect(map.get("conv_missing")).toBeUndefined();
  });
});

describe("patchGroupReplyMode", () => {
  test("updates one group's replyMode without dropping other groups or policies", () => {
    const next = patchGroupReplyMode(
      [
        {
          chatId: "oc_a",
          policy: "allowlist",
          allowedSenders: ["ou_1"],
          requireMention: false,
          replyMode: "direct",
        },
        {
          chatId: "oc_b",
          policy: "open",
          allowedSenders: null,
          requireMention: true,
          replyMode: null,
        },
      ],
      "oc_a",
      "thread",
    );
    expect(next).toEqual({
      oc_a: {
        policy: "allowlist",
        allowedSenders: ["ou_1"],
        requireMention: false,
        replyMode: "thread",
      },
      oc_b: {
        policy: "open",
        requireMention: true,
      },
    });
  });

  test("adds a new group entry when chatId was not yet configured", () => {
    const next = patchGroupReplyMode([], "oc_new", "thread");
    expect(next).toEqual({ oc_new: { replyMode: "thread" } });
  });
});
