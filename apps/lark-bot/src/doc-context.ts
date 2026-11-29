/**
 * What a comment-triggered run reads (ADR 0044 follow-up, found by the live
 * acceptance): the comment is the REQUEST, the document is the CONTEXT. Handing
 * over only the comment made "summarize this document" impossible without
 * tools — the model improvised, hit a permission approval, and parked in a lane
 * that cannot ask (`ps aux | grep` was its first idea). Passing the text makes
 * the common asks plain-text work again.
 *
 * Two parts, split for the same reason as everywhere else in this app: a pure
 * composer that can be tested, and a thin fetcher whose failure is boring.
 */

/** A document longer than this is clipped rather than crowded in. The comment
 *  is the message; the document rides along so the model has something to read. */
export const DOC_TEXT_LIMIT = 20_000;
const DOC_FETCH_TIMEOUT_MS = 60_000;
/** Bounded UTF-8 read ceiling (4x char limit covers worst-case multibyte CJK)
 *  so >1MB docs clip cleanly instead of failing with spawnSync ENOBUFS. */
const MAX_DOC_STDOUT_BYTES = DOC_TEXT_LIMIT * 4;
const MAX_DOC_STDERR_BYTES = 4_096;

/** The run's input text: the comment, then the document when we have it. */
export function composeCommentRunText(input: {
  body: string;
  fileToken: string;
  docText: string | null;
}): string {
  const body = input.body.trim();
  const doc = input.docText?.trim() ?? "";
  if (doc === "") {
    // Say what happened instead of silently dropping the context: a model told
    // nothing will go looking, and looking is what needs approval.
    return `${body}\n\n<document token="${input.fileToken}" note="正文未取到，只有令牌" />`;
  }
  const clipped =
    doc.length > DOC_TEXT_LIMIT
      ? `${doc.slice(0, DOC_TEXT_LIMIT)}\n\n（文档过长，此处已截断）`
      : doc;
  return `${body}\n\n<document token="${input.fileToken}">\n${clipped}\n</document>`;
}

export interface FetchDocTextOptions {
  /** The lark-cli profile this bot runs with (it holds the app credentials). */
  profile: string;
  fileToken: string;
  /** Injection point for tests; defaults to asynchronously spawning lark-cli. */
  run?: (args: string[]) => { code: number; out: string } | Promise<{ code: number; out: string }>;
}

async function readStreamBounded(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  onLimit?: () => void,
): Promise<{ text: string; truncated: boolean }> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        const keep = maxBytes - total;
        if (keep > 0) chunks.push(value.subarray(0, keep));
        total = maxBytes;
        truncated = true;
        onLimit?.();
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    /* child killed on timeout or cap */
  } finally {
    reader.releaseLock();
  }
  return { text: Buffer.concat(chunks, total).toString("utf8"), truncated };
}

async function spawnLarkDocFetch(args: string[]): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(["lark-cli", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  let capped = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      proc.kill("SIGKILL");
    } catch {
      /* best-effort */
    }
  }, DOC_FETCH_TIMEOUT_MS);
  try {
    const [stdoutRes, stderrRes, exitCode] = await Promise.all([
      readStreamBounded(proc.stdout, MAX_DOC_STDOUT_BYTES, () => {
        capped = true;
        try {
          proc.kill("SIGTERM");
        } catch {
          /* best-effort */
        }
      }),
      readStreamBounded(proc.stderr, MAX_DOC_STDERR_BYTES),
      proc.exited,
    ]);
    if (timedOut) {
      return { code: -1, out: `lark-cli timed out after ${DOC_FETCH_TIMEOUT_MS}ms` };
    }
    // If we stopped early after reading MAX_DOC_STDOUT_BYTES, return the clipped
    // stdout cleanly rather than treating our own SIGTERM as a fetch failure.
    if (capped && stdoutRes.text.trim().length > 0) {
      return { code: 0, out: stdoutRes.text };
    }
    if (exitCode !== 0) {
      return { code: exitCode, out: stderrRes.text.trim() || stdoutRes.text.trim() };
    }
    // Keep stderr strictly out of <document> text on exit 0.
    return { code: 0, out: stdoutRes.text };
  } finally {
    clearTimeout(timer);
  }
}

/** The document's text, or null. Never throws and never blocks the event loop: a
 *  document the app cannot read means the run goes ahead with the comment
 *  alone, not that the comment is dropped. */
export async function fetchDocText(options: FetchDocTextOptions): Promise<string | null> {
  const run = options.run ?? spawnLarkDocFetch;
  let result: { code: number; out: string };
  try {
    result = await run([
      "--profile",
      options.profile,
      "docs",
      "+fetch",
      "--doc",
      options.fileToken,
      "--doc-format",
      "markdown",
      "--as",
      "bot",
    ]);
  } catch (err) {
    console.error(
      `[lark-bot] doc fetch failed for ${options.fileToken}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
  if (result.code !== 0) {
    console.error(
      `[lark-bot] doc fetch exit=${result.code} for ${options.fileToken}: ${result.out.slice(0, 200)}`,
    );
    return null;
  }
  const text = result.out.trim();
  return text === "" ? null : text;
}
