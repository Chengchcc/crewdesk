import type { EvalSuiteRow } from "@/lib/api";

export type EvalTargetKind = "agent" | "skill" | "workflow";

export type EvalGraderPayload = Record<string, unknown>;

export interface EvalCaseForm {
  id: string;
  name: string;
  inputText: string;
  /** True when target.kind === "skill" and the target skill must activate. */
  requireTargetSkill: boolean;
  /** Comma-separated tool names that must be called. */
  requiredTools: string;
  /** Comma-separated tool names that must NOT be called. */
  forbiddenTools: string;
  /** Comma-separated substrings that must appear in the final output. */
  mustContain: string;
  /** Comma-separated substrings that must NOT appear in the final output. */
  mustNotContain: string;
  /** Workflow expected terminal status (only used when target.kind === "workflow"). */
  expectedWorkflowStatus: "success" | "failure" | "waiting_human" | "any";
  /** Comma-separated node IDs the workflow must visit. */
  requiredNodes: string;
  /** Simulated human replies to `ask_question`, one per line (multi-turn clarify -> dispatch). */
  mockAnswersText: string;
  /** Advanced graders (regex, jsonEquals, command_check, llm_judge, etc.) preserved across form edits. */
  extraGraders: EvalGraderPayload[];
  /** Preserved non-form case fields (tags, fixture, budget, trials). */
  preserved?: {
    tags?: string[];
    fixture?: Record<string, unknown>;
    /** Structured object mockAnswers from JSON mode preserved across visual edits. */
    structuredMockAnswers?: unknown[];
    budget?: Record<string, unknown>;
    trials?: number;
  };
}

export interface EvalSuiteForm {
  id: string;
  name: string;
  description: string;
  targetKind: EvalTargetKind;
  targetRef: string;
  targetAgentId: string;
  defaultModel: string;
  defaultTrials: number;
  maxTotalCostUsd: string;
  concurrency: number;
  cases: EvalCaseForm[];
}

export function splitCsv(raw: string): string[] {
  return raw
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Generate a valid `[A-Za-z0-9._-]+` suite id from target kind + ref. */
export function slugifySuiteId(kind: EvalTargetKind, ref: string): string {
  const prefix = kind === "workflow" ? "wf" : kind;
  const cleaned = ref
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned ? `${prefix}-${cleaned}` : `${prefix}-eval`;
}

/** Canonical URL back to the owning domain page of an eval target. */
export function targetDomainHref(kind: EvalTargetKind, ref: string): string {
  if (kind === "workflow") return `/workflows/${encodeURIComponent(ref)}`;
  if (kind === "agent") return `/team/${encodeURIComponent(ref)}`;
  return "/team/skills";
}

/** Direct edit URL for the owning domain asset when available. */
export function targetDomainEditHref(kind: EvalTargetKind, ref: string): string {
  if (kind === "workflow") return `/workflows/${encodeURIComponent(ref)}?edit=1`;
  if (kind === "agent") return `/team/${encodeURIComponent(ref)}/edit`;
  return "/team/skills";
}

/** Deep-link into `/system/evals` with the visual builder pre-filled for an asset. */
export function createEvalHref(input: {
  kind: EvalTargetKind;
  ref?: string;
  name?: string;
}): string {
  const params = new URLSearchParams();
  params.set("new", "1");
  params.set("kind", input.kind);
  if (input.ref) params.set("ref", input.ref);
  if (input.name) params.set("name", input.name);
  return `/system/evals?${params.toString()}`;
}

export function createEmptyCaseForm(kind: EvalTargetKind, index: number): EvalCaseForm {
  return {
    id: `case-${index + 1}`,
    name: "",
    inputText: kind === "workflow" ? "{}" : "",
    requireTargetSkill: kind === "skill",
    requiredTools: "",
    forbiddenTools: "",
    mustContain: "",
    mustNotContain: "",
    expectedWorkflowStatus: kind === "workflow" ? "success" : "any",
    requiredNodes: "",
    mockAnswersText: "",
    extraGraders: [],
  };
}

export function buildDefaultSuiteForm(input: {
  kind: EvalTargetKind;
  ref?: string;
  name?: string;
}): EvalSuiteForm {
  const ref = input.ref?.trim() ?? "";
  const displayName = input.name?.trim() || ref;
  const suiteId = ref ? slugifySuiteId(input.kind, ref) : `my-${input.kind}-eval`;
  const suiteName = displayName ? `${displayName} regression` : "";
  const firstCase = createEmptyCaseForm(input.kind, 0);
  if (input.kind === "skill") {
    firstCase.name = ref ? `Activates ${ref} cleanly` : "Activates target skill";
    firstCase.mustNotContain = "Internal server error";
  } else if (input.kind === "workflow") {
    firstCase.name = "Completes main path";
    firstCase.inputText = "{}";
    firstCase.expectedWorkflowStatus = "success";
  } else {
    firstCase.name = "Handles direct request";
    firstCase.mustNotContain = "Internal server error";
  }
  return {
    id: suiteId,
    name: suiteName,
    description: "",
    targetKind: input.kind,
    targetRef: ref,
    targetAgentId: "",
    defaultModel: "",
    defaultTrials: 1,
    maxTotalCostUsd: "0.5",
    concurrency: 2,
    cases: [firstCase],
  };
}

/** Convert an existing EvalSuiteRow into the visual form without losing advanced fields. */
export function suiteToForm(suite: EvalSuiteRow): EvalSuiteForm {
  const cases: EvalCaseForm[] = suite.cases.map((c, idx) => {
    let requireTargetSkill = false;
    const requiredTools: string[] = [];
    const forbiddenTools: string[] = [];
    const mustContain: string[] = [];
    const mustNotContain: string[] = [];
    let expectedWorkflowStatus: EvalCaseForm["expectedWorkflowStatus"] = "any";
    const requiredNodes: string[] = [];
    const extraGraders: EvalGraderPayload[] = [];

    for (const raw of c.graders as EvalGraderPayload[]) {
      const type = raw.type;
      if (
        type === "skill_activated" &&
        suite.target.kind === "skill" &&
        raw.skillName === suite.target.ref &&
        raw.expected !== false
      ) {
        requireTargetSkill = true;
      } else if (
        type === "tool_called" &&
        typeof raw.toolName === "string" &&
        !raw.argsMatch &&
        (raw.minCalls === undefined || raw.minCalls === 1)
      ) {
        requiredTools.push(raw.toolName);
      } else if (type === "tool_forbidden" && typeof raw.toolName === "string") {
        forbiddenTools.push(raw.toolName);
      } else if (type === "output_match" && !raw.regex && !raw.jsonEquals) {
        if (Array.isArray(raw.contains)) {
          for (const item of raw.contains) {
            if (typeof item === "string") mustContain.push(item);
          }
        }
        if (Array.isArray(raw.notContains)) {
          for (const item of raw.notContains) {
            if (typeof item === "string") mustNotContain.push(item);
          }
        }
      } else if (
        type === "workflow_outcome" &&
        !raw.expectedExit &&
        (!Array.isArray(raw.forbiddenNodes) || raw.forbiddenNodes.length === 0)
      ) {
        if (
          raw.expectedStatus === "success" ||
          raw.expectedStatus === "failure" ||
          raw.expectedStatus === "waiting_human"
        ) {
          expectedWorkflowStatus = raw.expectedStatus;
        }
        if (Array.isArray(raw.requiredNodes)) {
          for (const node of raw.requiredNodes) {
            if (typeof node === "string") requiredNodes.push(node);
          }
        }
      } else {
        extraGraders.push(raw);
      }
    }

    const rawFixture = c.fixture as Record<string, unknown> | undefined;
    const rawMockAnswers = Array.isArray(rawFixture?.mockAnswers) ? rawFixture.mockAnswers : [];
    const stringMockAnswers = rawMockAnswers.filter((x): x is string => typeof x === "string");
    const structuredMockAnswers = rawMockAnswers.filter((x) => typeof x !== "string");
    const restFixture = rawFixture
      ? Object.fromEntries(Object.entries(rawFixture).filter(([k]) => k !== "mockAnswers"))
      : undefined;

    return {
      id: c.id || `case-${idx + 1}`,
      name: c.name,
      inputText: typeof c.input === "string" ? c.input : JSON.stringify(c.input, null, 2),
      requireTargetSkill,
      requiredTools: requiredTools.join(", "),
      forbiddenTools: forbiddenTools.join(", "),
      mustContain: mustContain.join(", "),
      mustNotContain: mustNotContain.join(", "),
      expectedWorkflowStatus,
      requiredNodes: requiredNodes.join(", "),
      mockAnswersText: stringMockAnswers.join("\n"),
      extraGraders,
      preserved: {
        ...(c.tags?.length ? { tags: c.tags } : {}),
        ...(restFixture && Object.keys(restFixture).length > 0 ? { fixture: restFixture } : {}),
        ...(structuredMockAnswers.length > 0 ? { structuredMockAnswers } : {}),
        ...(c.budget ? { budget: c.budget as Record<string, unknown> } : {}),
        ...(c.trials !== undefined ? { trials: c.trials } : {}),
      },
    };
  });

  return {
    id: suite.id,
    name: suite.name,
    description: suite.description ?? "",
    targetKind: suite.target.kind,
    targetRef: suite.target.ref,
    targetAgentId: suite.target.agentId ?? "",
    defaultModel: suite.defaultModel ?? "",
    defaultTrials: suite.defaultTrials ?? 1,
    maxTotalCostUsd:
      suite.budget?.maxTotalCostUsd !== undefined ? String(suite.budget.maxTotalCostUsd) : "0.5",
    concurrency: suite.budget?.concurrency ?? 2,
    cases,
  };
}

/** Convert visual form back to the backend `EvalSuite` JSON payload. */
export function formToSuitePayload(form: EvalSuiteForm): Record<string, unknown> {
  const suiteId = form.id.trim();
  const targetRef = form.targetRef.trim();
  if (!suiteId) throw new Error("Suite ID is required");
  if (!targetRef) throw new Error("Target reference is required");
  if (form.cases.length === 0) throw new Error("Add at least one test case");

  const cases = form.cases.map((c, idx) => {
    const caseId = c.id.trim() || `case-${idx + 1}`;
    const caseName = c.name.trim() || caseId;
    let input: string | Record<string, unknown>;
    if (form.targetKind === "workflow") {
      const trimmed = c.inputText.trim() || "{}";
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          input = parsed as Record<string, unknown>;
        } else {
          input = { message: trimmed };
        }
      } catch {
        input = { message: trimmed };
      }
    } else {
      const trimmed = c.inputText.trim();
      if (!trimmed) throw new Error(`Case "${caseName}" requires an input message`);
      input = trimmed;
    }

    const graders: EvalGraderPayload[] = [...c.extraGraders];
    if (form.targetKind === "skill" && c.requireTargetSkill) {
      graders.push({ type: "skill_activated", skillName: targetRef, expected: true });
    }
    for (const toolName of splitCsv(c.requiredTools)) {
      graders.push({ type: "tool_called", toolName, minCalls: 1 });
    }
    for (const toolName of splitCsv(c.forbiddenTools)) {
      graders.push({ type: "tool_forbidden", toolName });
    }
    const contains = splitCsv(c.mustContain);
    const notContains = splitCsv(c.mustNotContain);
    if (contains.length > 0 || notContains.length > 0) {
      graders.push({
        type: "output_match",
        ...(contains.length > 0 ? { contains } : {}),
        ...(notContains.length > 0 ? { notContains } : {}),
      });
    }
    if (form.targetKind === "workflow") {
      const nodes = splitCsv(c.requiredNodes);
      if (c.expectedWorkflowStatus !== "any" || nodes.length > 0) {
        graders.push({
          type: "workflow_outcome",
          ...(c.expectedWorkflowStatus !== "any"
            ? { expectedStatus: c.expectedWorkflowStatus }
            : {}),
          ...(nodes.length > 0 ? { requiredNodes: nodes } : {}),
          forbidBudgetExhausted: true,
        });
      }
    }
    if (graders.length === 0) {
      graders.push(
        form.targetKind === "workflow"
          ? { type: "workflow_outcome", expectedStatus: "success", forbidBudgetExhausted: true }
          : { type: "output_match", notContains: ["Internal server error"] },
      );
    }

    const mockLines = c.mockAnswersText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const mergedMockAnswers = [...mockLines, ...(c.preserved?.structuredMockAnswers ?? [])];
    const fixture: Record<string, unknown> = {
      ...(c.preserved?.fixture ?? {}),
      ...(mergedMockAnswers.length > 0 ? { mockAnswers: mergedMockAnswers } : {}),
    };

    return {
      id: caseId,
      name: caseName,
      tags: c.preserved?.tags ?? [],
      input,
      ...(Object.keys(fixture).length > 0 ? { fixture } : {}),
      graders,
      ...(c.preserved?.budget
        ? { budget: c.preserved.budget }
        : { budget: { maxDurationMs: 120_000, maxToolCalls: 20 } }),
      ...(c.preserved?.trials !== undefined ? { trials: c.preserved.trials } : {}),
    };
  });

  const cap = Number.parseFloat(form.maxTotalCostUsd);
  const budget: Record<string, unknown> = {
    concurrency: Math.min(8, Math.max(1, form.concurrency || 2)),
    ...(Number.isFinite(cap) && cap > 0 ? { maxTotalCostUsd: cap } : {}),
  };

  return {
    id: suiteId,
    name: form.name.trim() || suiteId,
    description: form.description.trim(),
    target: {
      kind: form.targetKind,
      ref: targetRef,
      ...(form.targetKind === "skill" && form.targetAgentId.trim()
        ? { agentId: form.targetAgentId.trim() }
        : {}),
    },
    ...(form.defaultModel.trim() ? { defaultModel: form.defaultModel.trim() } : {}),
    defaultTrials: Math.min(10, Math.max(1, form.defaultTrials || 1)),
    budget,
    cases,
  };
}
