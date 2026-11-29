import type { TokenProvider } from "./lark-api.js";

/**
 * ADR 0044 decision 6: cloud-doc events are PER FILE. Measured on the isolated
 * app (2026-10-14): with the app-level subscription in place but no per-file
 * call, a real comment produced no event at all; after this call the event
 * arrived on the long connection within milliseconds.
 *
 * `file_type` belongs in the QUERY STRING — in the body the API answers
 * `field validation failed: file_type is required`, which cost three rounds to
 * find. The call is idempotent on the platform's side (`get_subscribe` reports
 * `is_subscribe: true` afterwards), so re-running it is safe.
 */

const EVENT_TYPE = "drive.notice.comment_add_v1";
const DRIVE_API = "/open-apis/drive/v1/files";
/** The response is small; a longer body means something unexpected answered. */
const DETAIL_LIMIT = 200;
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const AUTH_RETRY_CODES = new Set([99991663, 99991664]);

export interface SubscribeResult {
  ok: boolean;
  status: number;
  detail: string;
}

/** Registers this document for `drive.notice.comment_add_v1` notifications.
 *  Never throws: the caller logs the verdict and keeps working (a document that
 *  cannot be subscribed means no comment trigger for it, not a dead bot). */
export async function subscribeDocEvents(
  provider: TokenProvider,
  fileToken: string,
  fileType: string,
): Promise<SubscribeResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const token = await provider.getToken();
      const base = provider.getBaseUrl();
      const url =
        `${base}${DRIVE_API}/${encodeURIComponent(fileToken)}/subscribe` +
        `?file_type=${encodeURIComponent(fileType)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ event_type: EVENT_TYPE }),
        signal: AbortSignal.timeout(SUBSCRIBE_TIMEOUT_MS),
      });
      const raw = await res.text();
      const detail = raw.slice(0, DETAIL_LIMIT);
      if (res.status === 401 && attempt === 0) {
        provider.invalidate();
        continue;
      }
      if (!res.ok) {
        return { ok: false, status: res.status, detail };
      }
      // Feishu returns HTTP 200 with a JSON `{ code, msg }` envelope for
      // business/auth errors — verify `code === 0` so failures never poison
      // the local `comment_subscription` cache.
      let parsedCode: number | undefined;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === "object" && parsed !== null && "code" in parsed) {
          if (typeof parsed.code === "number") parsedCode = parsed.code;
        }
      } catch {
        // Non-JSON 200 body: reject rather than silently assuming subscribed.
        return { ok: false, status: res.status, detail };
      }
      if (parsedCode !== undefined && parsedCode !== 0) {
        if (AUTH_RETRY_CODES.has(parsedCode) && attempt === 0) {
          provider.invalidate();
          continue;
        }
        return { ok: false, status: res.status, detail };
      }
      return { ok: parsedCode === 0, status: res.status, detail };
    } catch (err) {
      return { ok: false, status: 0, detail: err instanceof Error ? err.message : String(err) };
    }
  }
  return { ok: false, status: 0, detail: "auth retry exhausted" };
}
