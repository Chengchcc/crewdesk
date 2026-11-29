/**
 * M15.1: Normalize agent output markdown for Lark card rendering.
 * Handles: line endings, code fence closure, truncation, HTML escaping,
 * and image→link conversion.
 */

const MAX_CARD_MARKDOWN_CHARS = 12000;
const MAX_CARD_LINE_CHARS = 2000;

export interface NormalizedMarkdown {
  markdown: string;
  truncated: boolean;
  originalChars: number;
  renderedChars: number;
}

/** Slice without splitting a UTF-16 surrogate pair or an escaped HTML entity. */
function safeTruncate(text: string, maxChars: number): string {
  let end = Math.min(text.length, maxChars);
  // Avoid cutting between a high surrogate (0xD800–0xDBFF) and its low surrogate.
  if (end > 0 && end < text.length) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  let sliced = text.slice(0, end);
  // Avoid leaving a broken trailing HTML entity (`&amp;`, `&lt;`, `&gt;`).
  sliced = sliced.replace(/&(?:amp|lt|gt)?$/, "");
  return sliced;
}

export function normalizeForLarkMarkdown(input: string): NormalizedMarkdown {
  const originalChars = input.length;

  // 1. Normalize line endings
  let markdown = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // 2. Truncate lines exceeding MAX_CARD_LINE_CHARS
  const lines = markdown.split("\n");
  const truncatedLines = lines.map((line) =>
    line.length > MAX_CARD_LINE_CHARS ? `${safeTruncate(line, MAX_CARD_LINE_CHARS)}…` : line,
  );
  markdown = truncatedLines.join("\n");

  // 3. Convert image markdown to plain links (M15.1 skips image upload)
  markdown = markdown.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, "[$1]($2)");

  // 4. HTML entity escape for card markdown parser safety.
  // Protect URLs inside markdown links [text](url) from escaping.
  // First replace URLs with placeholders, escape the text, then restore.
  const urlPlaceholders: string[] = [];
  const URL_IN_LINK_RE = /\[([^\]]*)\]\(([^)]+)\)/g;
  markdown = markdown.replace(URL_IN_LINK_RE, (_full, text, url: string) => {
    const idx = urlPlaceholders.length;
    urlPlaceholders.push(url);
    return `[${text}](__URL_PLACEHOLDER_${idx}__)`;
  });

  markdown = markdown.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // Restore original URLs
  markdown = markdown.replace(/__URL_PLACEHOLDER_(\d+)__/g, (_full, idx: string) => {
    return urlPlaceholders[parseInt(idx, 10)] ?? "";
  });

  // 5. Truncate total length safely, then close any unclosed code fences AFTER
  // truncation so slicing inside a fenced block never leaves broken markdown.
  let truncated = false;
  if (markdown.length > MAX_CARD_MARKDOWN_CHARS) {
    truncated = true;
    let trimmed = safeTruncate(markdown, MAX_CARD_MARKDOWN_CHARS);
    if ((trimmed.match(/^```/gm) ?? []).length % 2 !== 0) {
      trimmed += "\n```";
    }
    markdown = `${trimmed}\n\n内容过长，已展示前 ${MAX_CARD_MARKDOWN_CHARS} 字。完整结果请在 Web 端查看。`;
  } else if ((markdown.match(/^```/gm) ?? []).length % 2 !== 0) {
    markdown += "\n```";
  }

  return {
    markdown,
    truncated,
    originalChars,
    renderedChars: markdown.length,
  };
}
