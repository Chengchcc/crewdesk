/** Pure detector & parser for structured workflow handoff messages (inputs & JSON outputs)
 *  so the chat timeline renders them as readable cards instead of raw single-line JSON walls. */

export type ParsedStructuredMessage =
  | {
      kind: "workflow_input";
      instructions: string;
      input: Record<string, unknown>;
      outputSchema?: Record<string, unknown>;
      retryNote?: string;
      rawJson: string;
      raw: string;
    }
  | {
      kind: "json_output" | "json_input";
      data: Record<string, unknown>;
      rawJson: string;
      raw: string;
    };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Extract a balanced JSON object starting at `startIdx` (which must point at `{`).
 *  Respects JSON string literals and escapes so embedded braces inside prose never break parsing. */
function extractBalancedJsonObject(
  text: string,
  startIdx: number,
): { obj: Record<string, unknown>; raw: string; endIdx: number } | null {
  if (text[startIdx] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        const slice = text.slice(startIdx, i + 1);
        try {
          const parsed: unknown = JSON.parse(slice);
          if (isPlainObject(parsed)) {
            return { obj: parsed, raw: slice, endIdx: i + 1 };
          }
        } catch {
          return null;
        }
        return null;
      }
    }
  }
  return null;
}

/** Try to parse a bare or fenced single JSON object `{ ... }` with at least `minKeys` entries. */
function parseWholeJsonObject(
  raw: string,
  minKeys = 1,
): { obj: Record<string, unknown>; rawJson: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (trimmed.startsWith("```")) {
    const fenceMatch = /^```(?:json|JSON)?\s*\n([\s\S]*?)\n```\s*$/.exec(trimmed);
    if (!fenceMatch) return null;
    candidate = fenceMatch[1]!.trim();
  }
  if (!candidate.startsWith("{") || !candidate.endsWith("}")) return null;

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (!isPlainObject(parsed)) return null;
    if (Object.keys(parsed).length < minKeys) return null;
    return { obj: parsed, rawJson: candidate };
  } catch {
    return null;
  }
}

const SCHEMA_MARKER = "Respond with ONLY a valid JSON object matching this schema:";

/** Detect workflow handoff prompts (`Input: {...}`) and structured JSON payloads. */
export function parseStructuredMessage(
  content: string,
  role: "user" | "assistant",
): ParsedStructuredMessage | null {
  if (!content || content.length > 200_000) return null;

  if (role === "user") {
    // 1. Workflow node handoff prompt built by `buildAgentPrompt`:
    //    "<instructions>\n\nInput: { ... }[\n\nRespond with ONLY ...: { ... }]"
    const inputMarkerMatch = /(?:^|\n)Input:\s*(\{)/.exec(content);
    if (inputMarkerMatch && inputMarkerMatch.index !== undefined) {
      const braceIdx = content.indexOf("{", inputMarkerMatch.index);
      const extracted = extractBalancedJsonObject(content, braceIdx);
      if (extracted) {
        const instructions = content.slice(0, inputMarkerMatch.index).trim();
        let rest = content.slice(extracted.endIdx).trim();
        let outputSchema: Record<string, unknown> | undefined;
        const schemaIdx = rest.indexOf(SCHEMA_MARKER);
        if (schemaIdx >= 0) {
          const schemaBrace = rest.indexOf("{", schemaIdx + SCHEMA_MARKER.length);
          if (schemaBrace >= 0) {
            const schemaExtracted = extractBalancedJsonObject(rest, schemaBrace);
            if (schemaExtracted) {
              outputSchema = schemaExtracted.obj;
              const beforeSchema = rest.slice(0, schemaIdx).trim();
              const afterSchema = rest.slice(schemaExtracted.endIdx).trim();
              rest = [beforeSchema, afterSchema].filter(Boolean).join("\n\n");
            }
          }
        }
        return {
          kind: "workflow_input",
          instructions,
          input: extracted.obj,
          ...(outputSchema ? { outputSchema } : {}),
          ...(rest ? { retryNote: rest } : {}),
          rawJson: extracted.raw,
          raw: content,
        };
      }
    }

    // 2. Pure JSON object sent as a user handoff payload (require >= 2 keys or nested structure)
    const whole = parseWholeJsonObject(content, 1);
    if (whole) {
      const entries = Object.entries(whole.obj);
      const hasComplex = entries.some(([, v]) => typeof v === "object" && v !== null);
      if (entries.length >= 2 || hasComplex) {
        return { kind: "json_input", data: whole.obj, rawJson: whole.rawJson, raw: content };
      }
    }
    return null;
  }

  // Assistant structured JSON output (workflow agent node output, tool-like JSON contract, etc.)
  const whole = parseWholeJsonObject(content, 1);
  if (whole) {
    return { kind: "json_output", data: whole.obj, rawJson: whole.rawJson, raw: content };
  }
  return null;
}

export interface ClassifiedJsonFields {
  verdict?: { key: string; value: string; tone: "ok" | "warn" | "err" | "neutral" };
  paths: Array<{ key: string; value: string }>;
  scalars: Array<{ key: string; value: string }>;
  narratives: Array<{ key: string; value: string }>;
  complex: Array<{ key: string; value: unknown }>;
}

const VERDICT_KEYS = new Set(["verdict", "decision", "status", "passed", "ok", "result"]);
const NARRATIVE_KEYS = new Set([
  "summary",
  "chaptergoal",
  "reason",
  "feedback",
  "revisionnotes",
  "notes",
  "conclusion",
  "message",
  "description",
  "humanquestions",
  "fixtasks",
  "plan",
]);

function verdictToneOf(val: string): "ok" | "warn" | "err" | "neutral" {
  const lower = val.trim().toLowerCase();
  if (
    ["pass", "passed", "approve", "approved", "ok", "true", "ready", "success", "ship"].includes(
      lower,
    )
  ) {
    return "ok";
  }
  if (["revise", "rework", "warn", "warning", "hold", "needs_human", "partial"].includes(lower)) {
    return "warn";
  }
  if (["fail", "failed", "reject", "rejected", "error", "false", "blocked"].includes(lower)) {
    return "err";
  }
  return "neutral";
}

function isPathLike(key: string, value: string): boolean {
  const k = key.toLowerCase();
  if (k.endsWith("path") || k.endsWith("file") || k.endsWith("url")) return true;
  if (
    value.startsWith("artifacts://") ||
    value.startsWith("wiki://") ||
    value.startsWith("http://") ||
    value.startsWith("https://") ||
    /^(?:drafts|outline|reports|wiki|sources|style|src|apps|packages|docs)\/\S+$/.test(value)
  ) {
    return true;
  }
  return false;
}

/** Bucket JSON object entries into visual card zones (verdict badge, file chips,
 *  compact scalar grid, editorial narrative blocks, and nested structures). */
export function classifyJsonFields(data: Record<string, unknown>): ClassifiedJsonFields {
  const result: ClassifiedJsonFields = {
    paths: [],
    scalars: [],
    narratives: [],
    complex: [],
  };

  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null || value === "") continue;
    const lowerKey = key.toLowerCase();

    if (
      !result.verdict &&
      VERDICT_KEYS.has(lowerKey) &&
      (typeof value === "string" || typeof value === "boolean") &&
      String(value).length <= 32
    ) {
      const text = String(value);
      result.verdict = { key, value: text, tone: verdictToneOf(text) };
      continue;
    }

    if (typeof value === "string") {
      if (isPathLike(key, value) && !value.includes("\n") && value.length <= 180) {
        result.paths.push({ key, value });
      } else if (NARRATIVE_KEYS.has(lowerKey) || value.length > 64 || value.includes("\n")) {
        result.narratives.push({ key, value });
      } else {
        result.scalars.push({ key, value });
      }
      continue;
    }

    if (typeof value === "number" || typeof value === "boolean") {
      result.scalars.push({ key, value: String(value) });
      continue;
    }

    result.complex.push({ key, value });
  }

  return result;
}
