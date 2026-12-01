import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** One bound chat as the bot reports it (diagnostics heartbeat ->
 *  runtime-ops `surfaces.lark.chats`; the bot's SQLite stays the authority,
 *  the backend only mirrors it). */
export type BoundChat = {
  chatId: string;
  /** Resolved by the bot from the OpenAPI; null until the lookup lands, and
   *  the UI then falls back to the id. */
  chatName?: string | null;
  chatType: string | null;
  chatMode: string | null;
  conversations: number;
  /** Bound backend conversation IDs attached to this chat (newest first). */
  conversationIds?: string[];
  topicRootMessageId: string | null;
};

export type BoundLarkChat = BoundChat & {
  agentId: string;
  agentName: string;
};

export type LarkGroupConfigRow = {
  chatId: string;
  policy: "open" | "allowlist" | "disabled" | null;
  allowedSenders: string[] | null;
  requireMention: boolean | null;
  replyMode: "direct" | "thread" | null;
};

export type LarkGroupPatchMap = Record<
  string,
  {
    policy?: "open" | "allowlist" | "disabled";
    allowedSenders?: string[];
    requireMention?: boolean;
    replyMode?: "direct" | "thread";
  }
>;

function parseBoundChatArray(raw: unknown): BoundChat[] {
  if (!Array.isArray(raw)) return [];
  const out: BoundChat[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.chatId !== "string" || row.chatId.length === 0) continue;
    const conversationIds = Array.isArray(row.conversationIds)
      ? row.conversationIds.filter((id): id is string => typeof id === "string" && id.length > 0)
      : undefined;
    out.push({
      chatId: row.chatId,
      chatName: typeof row.chatName === "string" && row.chatName.length > 0 ? row.chatName : null,
      chatType: typeof row.chatType === "string" ? row.chatType : null,
      chatMode: typeof row.chatMode === "string" ? row.chatMode : null,
      conversations: typeof row.conversations === "number" ? row.conversations : 0,
      ...(conversationIds ? { conversationIds } : {}),
      topicRootMessageId:
        typeof row.topicRootMessageId === "string" ? row.topicRootMessageId : null,
    });
  }
  return out;
}

/** Narrow the open-ended surface payload without trusting it: the field is
 *  `unknown[]` on the wire, so anything malformed is dropped rather than
 *  rendered as "undefined". */
export function boundChatsOf(runtime: unknown): BoundChat[] {
  if (typeof runtime !== "object" || runtime === null) return [];
  const surfaces = (runtime as { surfaces?: unknown }).surfaces;
  if (typeof surfaces !== "object" || surfaces === null) return [];
  const lark = (surfaces as Record<string, unknown>).lark;
  if (typeof lark !== "object" || lark === null) return [];
  return parseBoundChatArray((lark as { chats?: unknown }).chats);
}

/** Extract all bound Lark chats across every agent from `GET /api/ops/surfaces`. */
export function boundChatsFromSurfaces(surfaces: unknown): BoundLarkChat[] {
  if (!Array.isArray(surfaces)) return [];
  const out: BoundLarkChat[] = [];
  for (const item of surfaces) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (row.surface !== "lark" || typeof row.agentId !== "string") continue;
    const agentName = typeof row.agentName === "string" ? row.agentName : row.agentId;
    for (const chat of parseBoundChatArray(row.chats)) {
      out.push({ ...chat, agentId: row.agentId, agentName });
    }
  }
  return out;
}

/** Map each bound backend `conversationId` to its Lark chat metadata (name, id, mode). */
export function conversationLarkChatMap(surfaces: unknown): Map<string, BoundLarkChat> {
  const byConversation = new Map<string, BoundLarkChat>();
  for (const chat of boundChatsFromSurfaces(surfaces)) {
    for (const cid of chat.conversationIds ?? []) {
      if (!byConversation.has(cid)) {
        byConversation.set(cid, chat);
      }
    }
  }
  return byConversation;
}

/** Produce a full replacement `lark.groups` payload that updates one chat's
 *  `replyMode` without dropping any other chat's policy, allowlist, or mention rule. */
export function patchGroupReplyMode(
  existingGroups: readonly LarkGroupConfigRow[] | undefined,
  chatId: string,
  replyMode: "direct" | "thread",
): LarkGroupPatchMap {
  const map: LarkGroupPatchMap = {};
  for (const g of existingGroups ?? []) {
    const entry: LarkGroupPatchMap[string] = {};
    if (g.policy) entry.policy = g.policy;
    if (g.allowedSenders && g.allowedSenders.length > 0) entry.allowedSenders = g.allowedSenders;
    if (g.requireMention !== null && g.requireMention !== undefined) {
      entry.requireMention = g.requireMention;
    }
    if (g.replyMode === "direct" || g.replyMode === "thread") entry.replyMode = g.replyMode;
    if (Object.keys(entry).length > 0) map[g.chatId] = entry;
  }
  map[chatId] = { ...(map[chatId] ?? {}), replyMode };
  return map;
}

export const larkKeys = {
  surface: (agentId: string) => ["lark", "surface", agentId] as const,
};

/** The surface read model, polled only while it is still moving: authorizing
 *  and starting are the two states that change without user action, so a
 *  settled surface costs one request, not a heartbeat. */
export function larkSurfaceQuery(agentId: string) {
  return queryOptions({
    queryKey: larkKeys.surface(agentId),
    queryFn: () => api.larkSurface(agentId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "authorizing" || status === "starting") return 3000;
      return false;
    },
  });
}
