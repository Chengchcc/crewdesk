/**
 * Slash-command parser & help text shared by `ingest.ts` (execution) and
 * `main.ts` (`MergeHold` bypass) so command recognition never drifts between
 * layers.
 */

export type SlashCommand =
  | { kind: "new"; initialPrompt?: string }
  | { kind: "bind"; conversationId: string | null }
  | { kind: "compact" }
  | { kind: "stop" }
  | { kind: "run_list" }
  | { kind: "run"; workflowId: string; prompt: string }
  | { kind: "help" };

export const SLASH_HELP_TEXT = [
  "可用命令：",
  "- /new [消息]（或 /clear）— 开启全新对话（可附带首条消息）",
  "- /bind <会话ID> — 将当前飞书群/话题绑定到已有的 Web 会话",
  "- /compact — 压缩当前对话的历史上下文",
  "- /stop — 停止当前会话正在运行的任务",
  "- /run — 列出可用的 workflow",
  "- /run <名字> [说明] — 启动指定 workflow",
  "- /help — 显示此帮助",
].join("\n");

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strip leading Feishu @mention tokens (`@_user_1` or `@DisplayName`) that
 *  appear in `event.mentions` so group commands like `@Bot /new` parse cleanly
 *  without ever stripping unmentioned literal text. */
export function stripLeadingMentions(
  content: string,
  mentions?: ReadonlyArray<{ key: string; name: string }>,
): string {
  let rest = content.trim();
  if (!mentions || mentions.length === 0) return rest;
  const tokens: string[] = [];
  for (const m of mentions) {
    if (m.key.trim().length > 0) tokens.push(m.key.trim());
    if (m.name.trim().length > 0) tokens.push(`@${m.name.trim()}`);
  }
  if (tokens.length === 0) return rest;
  // Longest token first so `@Bot Name` matches before `@Bot`.
  tokens.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`^(?:${tokens.map(escapeRegex).join("|")})(?:\\s+|$)`, "i");
  for (;;) {
    const next = rest.replace(pattern, "").trimStart();
    if (next === rest) break;
    rest = next;
  }
  return rest.trim();
}

/** Extract a canonical conversation ID from a raw `/bind` argument: accepts
 *  plain IDs (`conv_abc`), `chats://conv_abc`, or full Web URLs
 *  (`https://host/chat/conv_abc?foo=1#bar`). */
function normalizeBindConversationId(raw: string): string | null {
  let token = raw.trim();
  if (!token) return null;
  if (token.startsWith("chats://")) {
    token = token.slice("chats://".length);
  } else {
    const urlMatch = /^https?:\/\/[^\s/]+\/chat\/([^/?#\s]+)/i.exec(token);
    if (urlMatch?.[1]) {
      try {
        token = decodeURIComponent(urlMatch[1]);
      } catch {
        token = urlMatch[1];
      }
    }
  }
  token = token.split(/[?#\s]/)[0]?.replace(/\/+$/, "") ?? "";
  if (!/^[A-Za-z0-9._:-]+$/.test(token)) return null;
  return token;
}

export function parseSlashCommand(
  content: string,
  mentions?: ReadonlyArray<{ key: string; name: string }>,
): SlashCommand | null {
  const cleaned = stripLeadingMentions(content, mentions);
  if (!cleaned.startsWith("/")) return null;

  if (cleaned === "/stop") return { kind: "stop" };
  if (cleaned === "/compact") return { kind: "compact" };
  if (cleaned === "/help") return { kind: "help" };
  if (cleaned === "/clear") return { kind: "new" };
  if (cleaned === "/new") return { kind: "new" };

  if (cleaned === "/bind") return { kind: "bind", conversationId: null };
  const bindMatch = /^\/bind\s+([\s\S]+)$/.exec(cleaned);
  if (bindMatch?.[1]) {
    return { kind: "bind", conversationId: normalizeBindConversationId(bindMatch[1]) };
  }

  const newWithPrompt = /^\/new\s+([\s\S]+)$/.exec(cleaned);
  if (newWithPrompt?.[1]) {
    return { kind: "new", initialPrompt: newWithPrompt[1].trim() };
  }

  if (cleaned === "/run") return { kind: "run_list" };
  const runMatch = /^\/run\s+([A-Za-z0-9._-]+)(?:\s+([\s\S]+))?$/.exec(cleaned);
  if (runMatch?.[1]) {
    return { kind: "run", workflowId: runMatch[1], prompt: runMatch[2] ?? "" };
  }

  return null;
}
