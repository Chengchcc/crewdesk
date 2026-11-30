/** Decode a Next.js App Router dynamic segment param safely.
 *  Next.js passes percent-encoded path segments in `params` (e.g. `:` arrives as
 *  `%3A` for `workflow:<execId>:<nodeId>` or `eval:<runId>:<caseId>:<trial>`).
 *  Passing the still-encoded string to AHP URIs or query-string builders causes
 *  AHP `NOT_FOUND` and double-encoding (`%253A`). */
export function decodeRouteParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
