/** Canonical domain resource URI grammar & parser (single ontology across
 *  Backend, Web, Lark Bot, and Agent prompts).
 *
 *  Canonical forms (aligned 1:1 with core domain nouns — no mechanism URIs):
 *  - `artifacts://<folder>/<filename>[#L<start>[-L<end>]]`
 *  - `requirement://<requirementId>`
 *  - `workflow://<workflowId>[/runs/<executionId>]`
 *  - `wiki://<path>[#<heading>]`
 *  - `project://<projectId>[/tree/<branch> | /blob/<path>]`
 *  - `chat://<conversationId>[#seq=<start>[-<end>]]`
 *  - `agent://<agentId>`
 *
 *  Parser also accepts common input aliases (`artifact://`, `req://`, `wf://`,
 *  `conversation://`, and legacy `conversation:<id>[:<from>-<to>]`), while
 *  `formatResourceUri()` always emits the canonical form. */

export type ResourceKind =
  | "artifact"
  | "requirement"
  | "workflow"
  | "wiki"
  | "project"
  | "chat"
  | "agent";

export type ResourceRef =
  | {
      readonly kind: "artifact";
      readonly folder: string;
      readonly filename: string;
      readonly lines?: { readonly start: number; readonly end?: number };
    }
  | {
      readonly kind: "requirement";
      readonly requirementId: string;
    }
  | {
      readonly kind: "workflow";
      readonly workflowId: string;
      readonly executionId?: string;
    }
  | {
      readonly kind: "wiki";
      readonly path: string;
      readonly heading?: string;
    }
  | {
      readonly kind: "project";
      readonly projectId: string;
      readonly branch?: string;
      readonly path?: string;
    }
  | {
      readonly kind: "chat";
      readonly conversationId: string;
      readonly seq?: { readonly start: number; readonly end?: number };
    }
  | {
      readonly kind: "agent";
      readonly agentId: string;
    };

export interface ResourceUriMatch {
  readonly raw: string;
  readonly canonical: string;
  readonly ref: ResourceRef;
  readonly start: number;
  readonly end: number;
}

/** Canonical scheme names (without `://`). */
export const RESOURCE_SCHEMES = [
  "artifacts",
  "requirement",
  "workflow",
  "wiki",
  "project",
  "chat",
  "agent",
] as const;

/** All accepted scheme names (canonical + aliases), useful for sanitizers. */
export const RESOURCE_URI_PROTOCOLS = [
  "artifacts",
  "artifact",
  "requirement",
  "req",
  "workflow",
  "wf",
  "wiki",
  "project",
  "chat",
  "conversation",
  "agent",
] as const;

const SCHEME_ALIAS: Readonly<Record<string, ResourceKind>> = {
  artifacts: "artifact",
  artifact: "artifact",
  requirement: "requirement",
  req: "requirement",
  workflow: "workflow",
  wf: "workflow",
  wiki: "wiki",
  project: "project",
  chat: "chat",
  conversation: "chat",
  agent: "agent",
};

const SAFE_ID_RE = /^[A-Za-z0-9._:@-]+$/;
const LEGACY_CONVERSATION_RE = /^conversation:([A-Za-z0-9._-]+)(?::(\d+)(?:-(\d+))?)?$/;
const LINE_FRAGMENT_RE = /^L(\d+)(?:-L?(\d+))?$/i;
const SEQ_FRAGMENT_RE = /^(?:seq=)?(\d+)(?:-(\d+))?$/i;

function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isSafeSegment(seg: string): boolean {
  if (!seg || seg === "." || seg === "..") return false;
  if (hasControlChar(seg) || seg.includes("\\") || seg.includes("/")) return false;
  if (/^[a-zA-Z]:/.test(seg)) return false;
  return true;
}

function splitSafePath(rawPath: string): string[] | null {
  if (!rawPath || hasControlChar(rawPath)) return null;
  if (rawPath.startsWith("/") || rawPath.startsWith("\\") || /^[a-zA-Z]:/.test(rawPath)) {
    return null;
  }
  const normalized = rawPath.replace(/\\/g, "/");
  if (normalized.endsWith("/")) return null;
  const parts = normalized.split("/");
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (!isSafeSegment(part)) return null;
  }
  return parts;
}

function parseRange(startRaw: string, endRaw?: string): { start: number; end?: number } | null {
  const start = Number(startRaw);
  if (!Number.isInteger(start) || start < 1) return null;
  if (endRaw === undefined) return { start };
  const end = Number(endRaw);
  if (!Number.isInteger(end) || end < start) return null;
  return { start, end };
}

/** Parse a domain resource URI (canonical or supported alias) into a typed
 *  `ResourceRef`. Returns `null` on malformed syntax or unsafe paths. */
export function parseResourceUri(input: string): ResourceRef | null {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed) || hasControlChar(trimmed)) return null;

  // Legacy wiki provenance syntax: `conversation:<id>` or `conversation:<id>:<from>-<to>`
  const legacy = LEGACY_CONVERSATION_RE.exec(trimmed);
  if (legacy?.[1]) {
    const seq = legacy[2] ? parseRange(legacy[2], legacy[3]) : null;
    if (legacy[2] && !seq) return null;
    return {
      kind: "chat",
      conversationId: legacy[1],
      ...(seq ? { seq } : {}),
    };
  }

  const schemeSep = trimmed.indexOf("://");
  if (schemeSep <= 0) return null;
  const scheme = trimmed.slice(0, schemeSep).toLowerCase();
  const kind = SCHEME_ALIAS[scheme];
  if (!kind) return null;

  const rest = trimmed.slice(schemeSep + 3);
  if (!rest || rest.includes("?")) return null;

  const hashIdx = rest.indexOf("#");
  const body = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
  const fragment = hashIdx >= 0 ? rest.slice(hashIdx + 1) : undefined;
  if (!body) return null;
  if (hashIdx >= 0 && !fragment) return null;

  switch (kind) {
    case "artifact": {
      const parts = splitSafePath(body);
      if (!parts || parts.length < 2) return null;
      const filename = parts.pop()!;
      if (filename.includes("*")) return null;
      const folder = parts.join("/");
      let lines: { start: number; end?: number } | undefined;
      if (fragment !== undefined) {
        const m = LINE_FRAGMENT_RE.exec(fragment);
        if (!m?.[1]) return null;
        const parsed = parseRange(m[1], m[2]);
        if (!parsed) return null;
        lines = parsed;
      }
      return { kind: "artifact", folder, filename, ...(lines ? { lines } : {}) };
    }

    case "requirement": {
      if (fragment !== undefined || !SAFE_ID_RE.test(body) || !isSafeSegment(body)) return null;
      return { kind: "requirement", requirementId: body };
    }

    case "workflow": {
      if (fragment !== undefined) return null;
      const parts = splitSafePath(body);
      if (!parts) return null;
      if (parts.length === 1) {
        if (!SAFE_ID_RE.test(parts[0]!)) return null;
        return { kind: "workflow", workflowId: parts[0]! };
      }
      if (parts.length === 3 && parts[1] === "runs") {
        if (!SAFE_ID_RE.test(parts[0]!) || !SAFE_ID_RE.test(parts[2]!)) return null;
        return { kind: "workflow", workflowId: parts[0]!, executionId: parts[2]! };
      }
      return null;
    }

    case "wiki": {
      const parts = splitSafePath(body);
      if (!parts) return null;
      return {
        kind: "wiki",
        path: parts.join("/"),
        ...(fragment !== undefined ? { heading: fragment } : {}),
      };
    }

    case "project": {
      if (fragment !== undefined) return null;
      const parts = splitSafePath(body);
      if (!parts) return null;
      const projectId = parts[0]!;
      if (!SAFE_ID_RE.test(projectId)) return null;
      if (parts.length === 1) return { kind: "project", projectId };
      if (parts.length >= 3 && parts[1] === "tree") {
        return { kind: "project", projectId, branch: parts.slice(2).join("/") };
      }
      if (parts.length >= 3 && parts[1] === "blob") {
        return { kind: "project", projectId, path: parts.slice(2).join("/") };
      }
      return null;
    }

    case "chat": {
      if (!SAFE_ID_RE.test(body) || !isSafeSegment(body)) return null;
      let seq: { start: number; end?: number } | undefined;
      if (fragment !== undefined) {
        const m = SEQ_FRAGMENT_RE.exec(fragment);
        if (!m?.[1]) return null;
        const parsed = parseRange(m[1], m[2]);
        if (!parsed) return null;
        seq = parsed;
      }
      return { kind: "chat", conversationId: body, ...(seq ? { seq } : {}) };
    }

    case "agent": {
      if (fragment !== undefined || !SAFE_ID_RE.test(body) || !isSafeSegment(body)) return null;
      return { kind: "agent", agentId: body };
    }
  }
}

/** Serialize a typed `ResourceRef` into its canonical URI string. */
export function formatResourceUri(ref: ResourceRef): string {
  switch (ref.kind) {
    case "artifact": {
      const base = `artifacts://${ref.folder}/${ref.filename}`;
      if (!ref.lines) return base;
      return ref.lines.end !== undefined
        ? `${base}#L${ref.lines.start}-L${ref.lines.end}`
        : `${base}#L${ref.lines.start}`;
    }
    case "requirement":
      return `requirement://${ref.requirementId}`;
    case "workflow":
      return ref.executionId
        ? `workflow://${ref.workflowId}/runs/${ref.executionId}`
        : `workflow://${ref.workflowId}`;
    case "wiki":
      return ref.heading ? `wiki://${ref.path}#${ref.heading}` : `wiki://${ref.path}`;
    case "project": {
      if (ref.branch) return `project://${ref.projectId}/tree/${ref.branch}`;
      if (ref.path) return `project://${ref.projectId}/blob/${ref.path}`;
      return `project://${ref.projectId}`;
    }
    case "chat": {
      const base = `chat://${ref.conversationId}`;
      if (!ref.seq) return base;
      return ref.seq.end !== undefined
        ? `${base}#seq=${ref.seq.start}-${ref.seq.end}`
        : `${base}#seq=${ref.seq.start}`;
    }
    case "agent":
      return `agent://${ref.agentId}`;
  }
}

/** Map a `ResourceRef` to its Web application href (`null` for `artifact`,
 *  which opens the inline artifact preview modal rather than navigating). */
export function resourceWebHref(ref: ResourceRef): string | null {
  switch (ref.kind) {
    case "artifact":
      return null;
    case "requirement":
      return `/requirements/${encodeURIComponent(ref.requirementId)}`;
    case "workflow":
      return ref.executionId
        ? `/workflows/${encodeURIComponent(ref.workflowId)}/executions/${encodeURIComponent(ref.executionId)}`
        : `/workflows/${encodeURIComponent(ref.workflowId)}`;
    case "wiki":
      return `/wiki?path=${encodeURIComponent(ref.path)}`;
    case "project":
      return `/team/projects/${encodeURIComponent(ref.projectId)}`;
    case "chat": {
      const base = `/chat/${encodeURIComponent(ref.conversationId)}`;
      return ref.seq ? `${base}?at=${ref.seq.start}` : base;
    }
    case "agent":
      return `/team/${encodeURIComponent(ref.agentId)}`;
  }
}

/** Candidate token matcher for free-form prose: matches known `scheme://...`
 *  URIs and legacy `conversation:<id>[:<from>-<to>]` tokens, stopping before
 *  whitespace, brackets, quotes, and CJK punctuation. */
const CANDIDATE_URI_RE =
  /(?:(?:artifacts?|requirement|req|workflow|wf|wiki|project|chat|conversation|agent):\/\/[^\s<>()[\]"'`\u3001\u3002\uff0c\uff1b\uff1a\uff01\uff1f\uff09\u3011\u300f\u300d]+|conversation:[A-Za-z0-9._-]+(?::\d+(?:-\d+)?)?)/gi;

const TRAILING_ASCII_PUNCT_RE = /[.,;:!?]+$/;

/** Extract all valid domain resource URIs from a text string, stripping
 *  trailing sentence punctuation and ignoring malformed candidates. */
export function extractResourceUris(text: string): ResourceUriMatch[] {
  const matches: ResourceUriMatch[] = [];
  CANDIDATE_URI_RE.lastIndex = 0;
  let m: RegExpExecArray | null = CANDIDATE_URI_RE.exec(text);
  while (m !== null) {
    const start = m.index;
    let raw = m[0];
    // Trim trailing sentence punctuation (e.g. "see workflow://lint.")
    raw = raw.replace(TRAILING_ASCII_PUNCT_RE, "");
    const ref = parseResourceUri(raw);
    if (ref) {
      matches.push({
        raw,
        canonical: formatResourceUri(ref),
        ref,
        start,
        end: start + raw.length,
      });
    }
    m = CANDIDATE_URI_RE.exec(text);
  }
  return matches;
}

/** Accept either a bare domain ID/path OR a full domain URI of the expected
 *  kind, returning the unwrapped ID/path for backend tool handlers. */
export function unwrapResourceId(kind: ResourceKind, input: string): string {
  const trimmed = input.trim();
  const parsed = parseResourceUri(trimmed);
  if (!parsed || parsed.kind !== kind) return trimmed;
  switch (parsed.kind) {
    case "artifact":
      return formatResourceUri({
        kind: "artifact",
        folder: parsed.folder,
        filename: parsed.filename,
      });
    case "requirement":
      return parsed.requirementId;
    case "workflow":
      return parsed.workflowId;
    case "wiki":
      return parsed.path;
    case "project":
      return parsed.projectId;
    case "chat":
      return parsed.conversationId;
    case "agent":
      return parsed.agentId;
  }
}
