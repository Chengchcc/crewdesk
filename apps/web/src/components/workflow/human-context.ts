/** Extract readable upstream execution context for a workflow `human` gate so
 *  the reviewer immediately sees *what* was produced, *whether* auto-rework
 *  already ran, and *why* the previous node routed here — instead of seeing a
 *  bare approve/reject prompt. */

export interface HumanContextNodeRun {
  readonly nodeId: string;
  readonly status: string;
  readonly output?: Record<string, unknown> | null;
}

export interface HumanGateContextItem {
  readonly nodeId: string;
  readonly isDirectUpstream: boolean;
  readonly reworked: number;
  readonly verdict?: string;
  readonly files: ReadonlyArray<{ label: string; path: string }>;
  readonly metrics: ReadonlyArray<{ label: string; value: string }>;
  readonly summary?: string;
  readonly notes?: string;
  readonly extra: ReadonlyArray<{ key: string; value: string }>;
}

export interface HumanGateContext {
  readonly reworkRounds: number;
  readonly items: ReadonlyArray<HumanGateContextItem>;
}

const VERDICT_KEYS = ["verdict", "decision", "status"] as const;
const SUMMARY_KEYS = ["reason", "summary", "feedback", "conclusion", "message"] as const;
const NOTES_KEYS = ["revisionNotes", "fixTasks", "humanQuestions", "notes"] as const;
const FILE_KEY_RE = /(?:path|file|url)$/i;
const SKIP_KEYS = new Set(["_publish", "budgetGate"]);

function directUpstreamIds(definition: unknown, humanNodeId: string | undefined): Set<string> {
  const ids = new Set<string>();
  if (!humanNodeId || typeof definition !== "object" || definition === null) return ids;
  const edges = (definition as { edges?: unknown }).edges;
  if (!Array.isArray(edges)) return ids;
  for (const edge of edges) {
    if (typeof edge !== "object" || edge === null) continue;
    const e = edge as { from?: unknown; to?: unknown; kind?: unknown };
    if (e.kind === "rework") continue;
    if (e.to === humanNodeId && typeof e.from === "string") {
      ids.add(e.from);
    }
  }
  return ids;
}

function asNonEmptyString(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function formatExtraValue(v: unknown): string | undefined {
  if (typeof v === "string") return asNonEmptyString(v);
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    const items = v
      .map((item) => (typeof item === "string" ? item.trim() : JSON.stringify(item)))
      .filter((s) => s.length > 0);
    return items.length > 0 ? items.join("\n") : undefined;
  }
  if (typeof v === "object" && v !== null) {
    const json = JSON.stringify(v);
    return json && json !== "{}" ? json : undefined;
  }
  return undefined;
}

export function extractHumanGateContext(
  definition: unknown,
  nodeRuns: ReadonlyArray<HumanContextNodeRun>,
  humanNodeId?: string,
): HumanGateContext {
  const direct = directUpstreamIds(definition, humanNodeId);
  const supersededByNode = new Map<string, number>();
  const latestCompletedByNode = new Map<string, { run: HumanContextNodeRun; index: number }>();

  for (let i = 0; i < nodeRuns.length; i++) {
    const run = nodeRuns[i]!;
    if (run.nodeId === "start" || run.nodeId === humanNodeId) continue;
    if (run.status === "superseded") {
      supersededByNode.set(run.nodeId, (supersededByNode.get(run.nodeId) ?? 0) + 1);
      continue;
    }
    if (run.status === "completed") {
      latestCompletedByNode.set(run.nodeId, { run, index: i });
    }
  }

  let reworkRounds = 0;
  for (const count of supersededByNode.values()) {
    if (count > reworkRounds) reworkRounds = count;
  }

  const ordered = [...latestCompletedByNode.values()].sort((a, b) => {
    const aDirect = direct.has(a.run.nodeId) ? 1 : 0;
    const bDirect = direct.has(b.run.nodeId) ? 1 : 0;
    if (aDirect !== bDirect) return bDirect - aDirect;
    return b.index - a.index;
  });

  const items: HumanGateContextItem[] = [];
  for (const { run } of ordered) {
    const out = run.output;
    if (!out || typeof out !== "object" || Array.isArray(out)) continue;

    const used = new Set<string>(SKIP_KEYS);
    let verdict: string | undefined;
    for (const k of VERDICT_KEYS) {
      const s = asNonEmptyString(out[k]);
      if (s && s.length <= 40) {
        verdict = s;
        used.add(k);
        break;
      }
    }

    let summary: string | undefined;
    for (const k of SUMMARY_KEYS) {
      const s = asNonEmptyString(out[k]);
      if (s) {
        summary = s;
        used.add(k);
        break;
      }
    }

    let notes: string | undefined;
    for (const k of NOTES_KEYS) {
      if (used.has(k)) continue;
      const s = asNonEmptyString(out[k]);
      if (s && s !== summary) {
        notes = s;
        used.add(k);
        break;
      }
    }

    const files: Array<{ label: string; path: string }> = [];
    const metrics: Array<{ label: string; value: string }> = [];
    const extra: Array<{ key: string; value: string }> = [];

    for (const [k, v] of Object.entries(out)) {
      if (used.has(k)) continue;
      if (typeof v === "string" && FILE_KEY_RE.test(k)) {
        const s = asNonEmptyString(v);
        if (s && !s.startsWith("artifacts://")) {
          files.push({ label: k, path: s });
          used.add(k);
          continue;
        }
      }
      if (typeof v === "number" && Number.isFinite(v)) {
        metrics.push({ label: k, value: String(v) });
        used.add(k);
        continue;
      }
      if (typeof v === "boolean") {
        metrics.push({ label: k, value: String(v) });
        used.add(k);
        continue;
      }
      const formatted = formatExtraValue(v);
      if (formatted) {
        extra.push({ key: k, value: formatted });
      }
    }

    if (
      !verdict &&
      !summary &&
      !notes &&
      files.length === 0 &&
      metrics.length === 0 &&
      extra.length === 0
    ) {
      continue;
    }

    items.push({
      nodeId: run.nodeId,
      isDirectUpstream: direct.has(run.nodeId),
      reworked: supersededByNode.get(run.nodeId) ?? 0,
      ...(verdict ? { verdict } : {}),
      files,
      metrics,
      ...(summary ? { summary } : {}),
      ...(notes ? { notes } : {}),
      extra,
    });
  }

  return { reworkRounds, items };
}
