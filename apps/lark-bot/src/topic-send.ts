import type { Database } from "bun:sqlite";
import { ensureTopicRoot, getConversationBinding, rememberTopicKeys } from "./bindings-sqlite.js";
import {
  type ImageReplyResult,
  replyImageToMessage,
  sendImageToChat,
  uploadLarkImage,
} from "./image-upload.js";
import type { LarkReplyMode } from "./inbound-policy.js";
import type { TokenProvider } from "./lark-api.js";
import { type LarkSendResult, sendViaLarkCli } from "./lark-send.js";
import { replyInThreadFor } from "./topic-routing.js";

/** Send one message into its conversation's topic (ADR 0037) or directly into
 *  the chat when the binding is flat (DM or plain group in `"direct"` mode). */
export async function sendIntoTopic(input: {
  db: Database;
  profile: string;
  chatId: string;
  conversationId: string;
  text: string;
  idempotencyKey?: string;
  replyMode?: LarkReplyMode;
}): Promise<LarkSendResult> {
  const binding = getConversationBinding(input.db, input.conversationId);
  const replyInThread = replyInThreadFor(binding?.chatMode ?? null, input.replyMode ?? "direct");
  // Flat when DM, when plain group is configured for direct replies, or when
  // chatMode is unknown and there is no topic root to reply into.
  const flat =
    binding?.chatMode === "p2p" ||
    binding?.chatType === "p2p" ||
    (binding?.chatMode === "group" && !replyInThread) ||
    (!replyInThread && !binding?.topicRootMessageId);
  const result = await sendViaLarkCli({
    profile: input.profile,
    chatId: input.chatId,
    text: input.text,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    replyTo: flat ? null : ensureTopicRoot(input.db, input.chatId, input.conversationId),
    replyInThread,
  });
  if (result.ok && result.messageId && !flat) {
    const keys = result.threadId ? [result.messageId, result.threadId] : [result.messageId];
    rememberTopicKeys(input.db, input.chatId, input.conversationId, keys, Date.now());
  }
  return result;
}

/** Send one PRODUCED IMAGE into its conversation's topic (#65 output direction)
 *  or directly into the chat when flat (DM or plain group in `"direct"` mode). */
export async function sendImageIntoTopic(input: {
  db: Database;
  provider: TokenProvider;
  chatId: string;
  conversationId: string;
  bytes: Buffer;
  filename: string;
  mediaType: string;
  replyMode?: LarkReplyMode;
}): Promise<ImageReplyResult> {
  const binding = getConversationBinding(input.db, input.conversationId);
  const replyInThread = replyInThreadFor(binding?.chatMode ?? null, input.replyMode ?? "direct");
  const flat =
    binding?.chatMode === "p2p" ||
    binding?.chatType === "p2p" ||
    (binding?.chatMode === "group" && !replyInThread) ||
    (binding?.chatMode === null && !replyInThread && !binding?.topicRootMessageId);
  const rootMessageId = flat ? null : ensureTopicRoot(input.db, input.chatId, input.conversationId);
  // Check reply target BEFORE uploading bytes so a missing topic root never
  // wastes Feishu upload quota in an infinite retry loop.
  if (!flat && !rootMessageId) return { ok: false, error: "no topic root for image reply" };

  const imageKey = await uploadLarkImage(input.provider, {
    bytes: input.bytes,
    mediaType: input.mediaType,
    filename: input.filename,
  });
  if (!imageKey) return { ok: false, error: "image upload failed" };

  if (flat) {
    return sendImageToChat(input.provider, { chatId: input.chatId, imageKey });
  }
  const result = await replyImageToMessage(input.provider, {
    rootMessageId: rootMessageId!,
    imageKey,
    replyInThread,
  });
  if (result.ok && result.messageId) {
    const keys = result.threadId ? [result.messageId, result.threadId] : [result.messageId];
    rememberTopicKeys(input.db, input.chatId, input.conversationId, keys, Date.now());
  }
  return result;
}
