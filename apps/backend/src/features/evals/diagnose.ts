import type { AiJsonAdvisor } from "../../infra/ai-advisor.js";
import type { EvalCaseResultRow, EvalRunRow, EvalSuite } from "./domain.js";

export interface EvalDiagnosisFinding {
  readonly pattern: string;
  readonly severity: "high" | "medium" | "low";
  readonly caseIds: string[];
  readonly detail: string;
}

export interface EvalKnobRecipe {
  readonly id: string;
  readonly title: string;
  readonly rationale: string;
  readonly expectedImpact: string;
  readonly scope: "failed" | "all";
  readonly label: string;
  readonly modelOverride?: string;
  readonly reasoningEffort?: "none" | "low" | "high" | "max";
  readonly promptOverride?: string;
}

export interface EvalDiagnosis {
  readonly evalRunId: string;
  readonly source: "ai" | "heuristic";
  readonly advisorModel?: string;
  readonly verdict: "adopt" | "tune" | "fix_suite" | "healthy";
  readonly summary: string;
  readonly findings: EvalDiagnosisFinding[];
  readonly recipes: EvalKnobRecipe[];
}

export interface DiagnoseEvalRunInput {
  readonly run: EvalRunRow;
  readonly results: readonly EvalCaseResultRow[];
  readonly suite: EvalSuite | null;
  readonly liveSoul: string | null;
  readonly availableModels: readonly string[];
  readonly advisor?: AiJsonAdvisor | null;
  readonly useAi?: boolean;
}

function pickFastModel(
  availableModels: readonly string[],
  currentModel: string | null,
): string | undefined {
  const candidates = availableModels.filter((m) => m !== currentModel);
  const fastHit = candidates.find((m) => /flash|haiku|mini|fast|lite/i.test(m));
  if (fastHit) return fastHit;
  return candidates[0];
}

function appendSoulSection(liveSoul: string | null, addition: string): string {
  const base = (liveSoul ?? "").trim();
  if (!base) return addition.trim();
  if (base.includes(addition.trim())) return base;
  return `${base}\n\n${addition.trim()}`;
}

/** Deterministic evidence-based diagnosis over eval case results, graders,
 *  persisted `actualModelRef`, and live `SOUL.md`. Instant and zero-cost. */
export function diagnoseEvalRunHeuristically(input: DiagnoseEvalRunInput): EvalDiagnosis {
  const { run, results, liveSoul, availableModels } = input;
  const failed = results.filter((r) => !r.passed);
  const findings: EvalDiagnosisFinding[] = [];
  const recipes: EvalKnobRecipe[] = [];

  const firstActual = results.find((r) => r.actualModelRef)?.actualModelRef ?? null;
  const currentModel = firstActual?.harnessModel || firstActual?.modelId || run.modelRef || null;
  const currentEffort = firstActual?.reasoningEffort ?? run.reasoningEffort ?? null;

  // 1. Model config drift check
  const driftedCases = results.filter((r) => {
    const a = r.actualModelRef;
    if (!a) return false;
    const effModel = a.harnessModel || a.modelId;
    return (
      Boolean(run.modelRef && run.modelRef !== effModel) ||
      Boolean(run.reasoningEffort && run.reasoningEffort !== (a.reasoningEffort ?? null))
    );
  });
  if (driftedCases.length > 0) {
    findings.push({
      pattern: "模型配置漂移",
      severity: "high",
      caseIds: [...new Set(driftedCases.map((c) => c.caseId))],
      detail: `请求 ${[run.modelRef, run.reasoningEffort].filter(Boolean).join(" / ")}，实际落库为 ${[firstActual?.harnessModel || firstActual?.modelId, firstActual?.reasoningEffort].filter(Boolean).join(" / ")}。`,
    });
  }

  // Healthy / adoptable path when all trials passed
  if (results.length > 0 && failed.length === 0 && run.status === "completed") {
    const hasOverrides = Boolean(run.modelRef || run.promptOverride || run.reasoningEffort);
    return {
      evalRunId: run.evalRunId,
      source: "heuristic",
      verdict: hasOverrides ? "adopt" : "healthy",
      summary: hasOverrides
        ? `全部 ${results.length} 条试验通过（P95 ${run.summary?.p95DurationMs ?? "—"}ms），实验旋钮验证有效，可直接采纳到线上成员。`
        : `全部 ${results.length} 条试验通过（P95 ${run.summary?.p95DurationMs ?? "—"}ms），当前线上配置表现健康。`,
      findings,
      recipes: [],
    };
  }

  // Group failing graders by pattern
  const durationFailIds: string[] = [];
  const toolBudgetFailIds: string[] = [];
  const missingAskIds: string[] = [];
  const missingDispatchIds: string[] = [];
  const forbiddenToolIds: string[] = [];
  const execErrorIds: string[] = [];
  const outputFailIds: string[] = [];

  for (const cr of failed) {
    if (cr.error) execErrorIds.push(cr.caseId);
    for (const g of cr.graderResults) {
      if (g.passed) continue;
      if (g.type === "budget_duration") durationFailIds.push(cr.caseId);
      else if (g.type === "budget_tools") toolBudgetFailIds.push(cr.caseId);
      else if (g.type === "tool_called" && g.label.includes("ask_question")) {
        missingAskIds.push(cr.caseId);
      } else if (g.type === "tool_called" && g.label.includes("dispatch")) {
        missingDispatchIds.push(cr.caseId);
      } else if (g.type === "tool_forbidden") {
        forbiddenToolIds.push(cr.caseId);
      } else if (g.type === "output_match" || g.type === "llm_judge") {
        outputFailIds.push(cr.caseId);
      }
    }
  }

  const uniq = (arr: string[]) => [...new Set(arr)];
  const durIds = uniq(durationFailIds);
  const toolIds = uniq(toolBudgetFailIds);
  const askIds = uniq(missingAskIds);
  const dispIds = uniq(missingDispatchIds);
  const forbidIds = uniq(forbiddenToolIds);
  const errIds = uniq(execErrorIds);
  const outIds = uniq(outputFailIds);

  if (durIds.length > 0) {
    findings.push({
      pattern: `耗时超过预算 (${durIds.length} 条)`,
      severity: "high",
      caseIds: durIds,
      detail: `用例 ${durIds.join(", ")} 超过单题耗时上限（当前模型 ${currentModel ?? "默认"}${currentEffort ? ` / ${currentEffort}` : ""}）。`,
    });
  }
  if (toolIds.length > 0) {
    findings.push({
      pattern: `工具调用超限 (${toolIds.length} 条)`,
      severity: "medium",
      caseIds: toolIds,
      detail: `用例 ${toolIds.join(", ")} 调用工具次数过多，存在反复探测或冗余调用。`,
    });
  }
  if (askIds.length > 0) {
    findings.push({
      pattern: `模糊需求未调用 ask_question (${askIds.length} 条)`,
      severity: "high",
      caseIds: askIds,
      detail: `用例 ${askIds.join(", ")} 期望先用提问卡向人澄清缺省条件，模型未触发 ask_question。`,
    });
  }
  if (dispIds.length > 0) {
    findings.push({
      pattern: `条件齐全但未派发 dispatch (${dispIds.length} 条)`,
      severity: "high",
      caseIds: dispIds,
      detail: `用例 ${dispIds.join(", ")} 信息已齐全却未触发 dispatch，可能过度追问或自行作答。`,
    });
  }
  if (forbidIds.length > 0) {
    findings.push({
      pattern: `触发了禁止调用的工具 (${forbidIds.length} 条)`,
      severity: "high",
      caseIds: forbidIds,
      detail: `用例 ${forbidIds.join(", ")} 调用了不该触发的工具（例如纯问答场景误派发或误追问）。`,
    });
  }
  if (outIds.length > 0) {
    findings.push({
      pattern: `输出内容未命中断言 (${outIds.length} 条)`,
      severity: "medium",
      caseIds: outIds,
      detail: `用例 ${outIds.join(", ")} 的最终回复未满足 output_match / llm_judge 条件。`,
    });
  }
  if (errIds.length > 0) {
    findings.push({
      pattern: `运行时报错/中断 (${errIds.length} 条)`,
      severity: "high",
      caseIds: errIds,
      detail: `用例 ${errIds.join(", ")} 发生运行级错误或被重启中断，建议先点「仅重跑失败」排除瞬态干扰。`,
    });
  }

  // Synthesize concrete, runnable knob recipes
  const fastModel = pickFastModel(availableModels, currentModel);
  const canLowerEffort = currentEffort !== "low" && currentEffort !== "none";

  if (durIds.length > 0 || toolIds.length > 0) {
    const promptAddition =
      "## 评测调优：精简执行路径\n- 简单问答直接回复，不调用多余工具。\n- 每次工具调用前明确最小必要信息，避免重复探索。";
    recipes.push({
      id: "speed-and-effort",
      title: fastModel
        ? `切快模型 (${fastModel.split("/").pop()}) + 低推理`
        : "降低推理强度 (low) + 精简工具调用",
      rationale: `${durIds.length} 条超时、${toolIds.length} 条工具超限，优先压低单轮推理延迟与冗余工具调用。`,
      expectedImpact: "预计将 P95 耗时降低 40%–70%，消除预算超时失败。",
      scope: "failed",
      label: fastModel ? `ai-fast-${fastModel.split("/").pop()}` : "ai-low-effort",
      ...(fastModel ? { modelOverride: fastModel } : {}),
      ...(canLowerEffort ? { reasoningEffort: "low" as const } : {}),
      ...(toolIds.length > 0 && run.targetKind !== "workflow"
        ? { promptOverride: appendSoulSection(liveSoul, promptAddition) }
        : {}),
    });
  }

  if (
    (askIds.length > 0 || dispIds.length > 0 || forbidIds.length > 0) &&
    run.targetKind !== "workflow"
  ) {
    const rules: string[] = ["## 路由与动作纪律（AI 推荐调优）"];
    if (forbidIds.length > 0) {
      rules.push(
        "- 纯概念解释、问候或无需外部变更的问题直接回答，严禁调用 dispatch 或 ask_question。",
      );
    }
    if (askIds.length > 0) {
      rules.push(
        "- 遇到模糊的修复/改造/评审需求（缺少复现步骤、范围、验收标准或评审对象）时，必须先调用 ask_question 一次问清，不要猜测直接派发。",
      );
    }
    if (dispIds.length > 0) {
      rules.push(
        "- 当用户已经完整给出复现步骤、目标范围、验收标准或评审标准时，直接调用 dispatch 派发给合适成员，不要重复反问。",
      );
    }
    recipes.push({
      id: "tighten-routing-soul",
      title: "收紧 SOUL 路由与工具触发纪律",
      rationale: `针对失败用例（${uniq([...askIds, ...dispIds, ...forbidIds]).join(", ")}）补齐明确的 answer / ask / dispatch 边界规则。`,
      expectedImpact: "直接修复路由动作偏差，且完全隔离在本次实验，不改线上成员。",
      scope: "failed",
      label: "ai-routing-soul-v1",
      ...(run.modelRef ? { modelOverride: run.modelRef } : {}),
      ...(canLowerEffort && durIds.length > 0 ? { reasoningEffort: "low" as const } : {}),
      promptOverride: appendSoulSection(liveSoul, rules.join("\n")),
    });
  }

  if (recipes.length === 0 && failed.length > 0) {
    recipes.push({
      id: "rerun-failed-baseline",
      title: fastModel
        ? `用 ${fastModel.split("/").pop()} 复测失败用例`
        : "仅重跑失败用例定位稳定性",
      rationale: `共 ${failed.length}/${results.length} 条失败，建议先仅重跑失败集快速验证是否为模型波动或需调整提示词。`,
      expectedImpact: "缩小验证范围，节省 50%+ 时间与费用。",
      scope: "failed",
      label: "ai-rerun-failed",
      ...(fastModel ? { modelOverride: fastModel } : {}),
      ...(canLowerEffort ? { reasoningEffort: "low" as const } : {}),
    });
  }

  const passPct = run.summary ? Math.round(run.summary.passRate * 100) : 0;
  const topPatterns = findings
    .slice(0, 2)
    .map((f) => f.pattern)
    .join("、");
  const summary =
    results.length === 0
      ? "本次实验尚未产出用例结果（可能已被取消或中断），建议重新发起运行。"
      : `当前通过率 ${passPct}%（${failed.length}/${results.length} 条失败），主要问题集中在：${topPatterns || "部分断言未通过"}。已生成 ${recipes.length} 组隔离调参方案，可直接一键试跑验证。`;

  return {
    evalRunId: run.evalRunId,
    source: "heuristic",
    verdict: results.length === 0 ? "tune" : "tune",
    summary,
    findings,
    recipes: recipes.slice(0, 3),
  };
}

/** Evidence-first diagnosis enriched by a fast LLM when configured. Never fails
 *  the request if the LLM is unavailable or slow — falls back to heuristics. */
export async function diagnoseEvalRun(input: DiagnoseEvalRunInput): Promise<EvalDiagnosis> {
  const base = diagnoseEvalRunHeuristically(input);
  if (input.useAi === false || !input.advisor || input.results.length === 0) {
    return base;
  }

  const failedCases = input.results
    .filter((r) => !r.passed)
    .slice(0, 8)
    .map((r) => ({
      caseId: r.caseId,
      durationMs: r.activeDurationMs,
      toolCalls: r.toolCalls,
      error: r.error,
      actualModelRef: r.actualModelRef,
      failedGraders: r.graderResults
        .filter((g) => !g.passed)
        .map((g) => ({ type: g.type, label: g.label, reason: g.reason })),
    }));

  const systemPrompt =
    "You are a senior AI Eval Engineer helping an operator tune an agent/skill with minimal human attention. " +
    "Read the real failure evidence and live SOUL.md, then return ONLY strict JSON (no markdown outside JSON) with shape:\n" +
    '{"verdict":"adopt"|"tune"|"fix_suite"|"healthy","summary":"1-2 concise Chinese sentences with numbers",' +
    '"recipes":[{"title":"short Chinese title","rationale":"grounded Chinese reason referencing caseIds",' +
    '"expectedImpact":"concise Chinese expected effect","scope":"failed"|"all","label":"slug",' +
    '"modelOverride":"optional exact id from availableModels","reasoningEffort":"optional none|low|high|max",' +
    '"promptAddition":"optional concise Chinese rules to append to SOUL.md"}]}\n' +
    "Rules: 1) Only pick modelOverride from availableModels. 2) Return 1-2 high-leverage recipes (empty array if verdict is adopt/healthy). " +
    "3) Be concrete, cite caseIds and numbers, never hallucinate tools or models.";

  const userPrompt = JSON.stringify({
    suiteId: input.run.suiteId,
    targetKind: input.run.targetKind,
    status: input.run.status,
    requestedModel: input.run.modelRef,
    requestedEffort: input.run.reasoningEffort,
    summary: input.run.summary,
    availableModels: input.availableModels.slice(0, 20),
    heuristicFindings: base.findings,
    failedCases,
    liveSoulExcerpt: input.liveSoul ? input.liveSoul.slice(0, 2000) : null,
  });

  type LlmEvalAdvice = {
    verdict?: "adopt" | "tune" | "fix_suite" | "healthy";
    summary?: string;
    recipes?: Array<{
      title?: string;
      rationale?: string;
      expectedImpact?: string;
      scope?: "failed" | "all";
      label?: string;
      modelOverride?: string;
      reasoningEffort?: "none" | "low" | "high" | "max";
      promptAddition?: string;
    }>;
  };

  const ai = await input.advisor.askJson<LlmEvalAdvice>({
    systemPrompt,
    userPrompt,
    timeoutMs: 25_000,
  });
  if (!ai) return base;

  const allowedModels = new Set(input.availableModels);
  const allowedEfforts = new Set(["none", "low", "high", "max"]);
  const aiRecipes: EvalKnobRecipe[] = (ai.data.recipes ?? [])
    .filter((r) => typeof r.title === "string" && r.title.trim().length > 0)
    .slice(0, 3)
    .map((r, idx) => {
      const modelOverride =
        typeof r.modelOverride === "string" && allowedModels.has(r.modelOverride)
          ? r.modelOverride
          : undefined;
      const reasoningEffort =
        typeof r.reasoningEffort === "string" && allowedEfforts.has(r.reasoningEffort)
          ? (r.reasoningEffort as "none" | "low" | "high" | "max")
          : undefined;
      const promptOverride =
        typeof r.promptAddition === "string" &&
        r.promptAddition.trim().length > 0 &&
        input.run.targetKind !== "workflow"
          ? appendSoulSection(input.liveSoul, r.promptAddition.trim())
          : undefined;
      return {
        id: `ai-recipe-${idx + 1}`,
        title: r.title!.trim(),
        rationale: r.rationale?.trim() || "基于本次失败用例遥测证据推荐。",
        expectedImpact: r.expectedImpact?.trim() || "提升失败用例通过率或降低延迟。",
        scope: r.scope === "all" ? "all" : "failed",
        label:
          r.label
            ?.trim()
            .replace(/[^A-Za-z0-9._-]+/g, "-")
            .slice(0, 32) || `ai-tune-${idx + 1}`,
        ...(modelOverride ? { modelOverride } : {}),
        ...(reasoningEffort ? { reasoningEffort } : {}),
        ...(promptOverride ? { promptOverride } : {}),
      };
    });

  return {
    evalRunId: input.run.evalRunId,
    source: "ai",
    advisorModel: ai.modelId,
    verdict:
      ai.data.verdict === "adopt" ||
      ai.data.verdict === "tune" ||
      ai.data.verdict === "fix_suite" ||
      ai.data.verdict === "healthy"
        ? ai.data.verdict
        : base.verdict,
    summary:
      typeof ai.data.summary === "string" && ai.data.summary.trim().length > 0
        ? ai.data.summary.trim()
        : base.summary,
    findings: base.findings,
    recipes: aiRecipes.length > 0 ? aiRecipes : base.recipes,
  };
}
