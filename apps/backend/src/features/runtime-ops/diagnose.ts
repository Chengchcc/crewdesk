import type { AiJsonAdvisor } from "../../infra/ai-advisor.js";
import type { RunTraceBundle, RunTraceNode, RuntimeOpsStore } from "./store.js";

type RunEventRow = ReturnType<RuntimeOpsStore["listRunEvents"]>[number];
type TelemetrySummary = ReturnType<RuntimeOpsStore["telemetrySummary"]>;

export type RunDiagnosisCategory =
  | "healthy"
  | "tool_rejection"
  | "timeout"
  | "spinning"
  | "model_or_provider"
  | "subrun_failure"
  | "aborted"
  | "unknown";

export interface RunDiagnosisAction {
  readonly kind: "promote_eval" | "tune_member" | "open_chat" | "check_provider" | "none";
  readonly label: string;
  readonly detail: string;
}

export interface RunDiagnosis {
  readonly runId: string;
  readonly status: string;
  readonly source: "ai" | "heuristic";
  readonly advisorModel?: string;
  readonly category: RunDiagnosisCategory;
  readonly headline: string;
  readonly rootCause: string;
  readonly evidence: string[];
  readonly suggestedAction: RunDiagnosisAction;
}

export interface OpsDigestItem {
  readonly id: string;
  readonly severity: "high" | "medium" | "low";
  readonly title: string;
  readonly detail: string;
  readonly runId?: string;
  readonly href: string;
  readonly actionLabel: string;
}

export interface OpsAnomalyDigest {
  readonly healthy: boolean;
  readonly headline: string;
  readonly items: OpsDigestItem[];
}

function findNode(root: RunTraceNode, targetId: string): RunTraceNode | null {
  if (root.runId === targetId) return root;
  for (const child of root.children) {
    const found = findNode(child, targetId);
    if (found) return found;
  }
  return null;
}

function stringifyShort(v: unknown, max = 140): string {
  if (typeof v === "string") return v.length > max ? `${v.slice(0, max)}…` : v;
  try {
    const s = JSON.stringify(v);
    return s.length > max ? `${s.slice(0, max)}…` : s;
  } catch {
    return String(v).slice(0, max);
  }
}

/** Deterministic evidence-based root-cause analysis for a single Agent Run. */
export function diagnoseRunHeuristically(input: {
  trace: RunTraceBundle;
  events: readonly RunEventRow[];
}): RunDiagnosis {
  const { trace, events } = input;
  const focus = findNode(trace.tree, trace.focusRunId) ?? trace.tree;
  const errorText = focus.error ?? "";
  const evidence: string[] = [];

  // Tool errors from toolPayloads + events
  const toolErrorSamples: Array<{ name: string; detail: string }> = [];
  const callNames = new Map<string, string>();
  for (const ev of events) {
    if (
      (ev.type === "tool_call" || ev.type === "tool_started" || ev.type === "tool_result") &&
      typeof ev.data.callId === "string" &&
      typeof ev.data.toolName === "string"
    ) {
      callNames.set(ev.data.callId, ev.data.toolName);
    }
  }
  for (const [callId, snap] of Object.entries(trace.toolPayloads)) {
    if (!snap.isError) continue;
    const name = callNames.get(callId) ?? callId.slice(0, 12);
    toolErrorSamples.push({ name, detail: stringifyShort(snap.output ?? "tool error") });
  }

  const totalToolCalls = Object.keys(trace.toolPayloads).length;
  const failedChildren = focus.children.filter(
    (c) => c.status === "failed" || c.status === "timeout" || c.status === "aborted",
  );

  if (focus.activeDurationMs != null) {
    evidence.push(
      `纯执行 ${Math.round((focus.activeDurationMs / 1000) * 10) / 10}s` +
        (focus.humanWaitMs > 0 ? `（含人工等待 ${Math.round(focus.humanWaitMs / 1000)}s）` : ""),
    );
  }
  if (totalToolCalls > 0) {
    evidence.push(
      `工具调用 ${totalToolCalls} 次${toolErrorSamples.length > 0 ? `，其中失败 ${toolErrorSamples.length} 次` : ""}`,
    );
  }
  if (errorText) {
    evidence.push(`终态错误：${stringifyShort(errorText, 160)}`);
  }
  for (const sample of toolErrorSamples.slice(0, 2)) {
    evidence.push(`工具报错 [${sample.name}]：${sample.detail}`);
  }
  if (failedChildren.length > 0) {
    evidence.push(
      `子运行失败 ${failedChildren.length} 个（${failedChildren.map((c) => `${c.agentId}:${c.status}`).join(", ")}）`,
    );
  }

  const isSpinning =
    totalToolCalls >= 8 &&
    (focus.activeDurationMs ?? 0) >= 60_000 &&
    (focus.usage?.outputTokens ?? 0) <= 50;

  let category: RunDiagnosisCategory = "unknown";
  let headline: string;
  let rootCause: string;
  let suggestedAction: RunDiagnosisAction = {
    kind: "promote_eval",
    label: "沉淀为回归用例",
    detail: "将本次运行保存进评测集，方便后续调参复测。",
  };

  if (
    focus.status === "completed" &&
    toolErrorSamples.length === 0 &&
    failedChildren.length === 0
  ) {
    category = "healthy";
    headline = "本次运行正常完成，无工具报错或子任务失败。";
    rootCause = `成员 ${focus.agentId} 使用 ${focus.modelId} 在 ${Math.round((focus.activeDurationMs ?? 0) / 100) / 10}s 内完成全部步骤。`;
    suggestedAction = {
      kind: "none",
      label: "无需修复",
      detail: "如结果表现优秀，可顺手点赞或沉淀为正向黄金用例。",
    };
  } else if (
    /401|403|429|rate limit|api key|econnrefused|fetch failed|provider|unauthorized|quota|model not found/i.test(
      errorText,
    )
  ) {
    category = "model_or_provider";
    headline = "模型接口鉴权、限流或网络异常导致运行失败。";
    rootCause = `底层模型（${focus.modelId}）返回上游错误：${stringifyShort(errorText, 180)}。这属于 Provider/凭证问题，而非 Prompt 或代码问题。`;
    suggestedAction = {
      kind: "check_provider",
      label: "检查模型与凭证",
      detail: "前往系统设置检查对应 Provider API Key、Base URL 或切换备用模型。",
    };
  } else if (focus.status === "timeout" || /timeout|timed out/i.test(errorText)) {
    category = "timeout";
    headline =
      toolErrorSamples.length > 0
        ? `工具调用受阻并最终超时（${toolErrorSamples[0]?.name}）。`
        : "执行耗时超过上限导致超时终止。";
    rootCause =
      toolErrorSamples.length > 0
        ? `执行过程中工具 ${toolErrorSamples[0]?.name} 报错或长时间无响应，拖垮整体耗时。`
        : `模型 ${focus.modelId} 连续多步推理耗时过长（纯执行 ${Math.round((focus.activeDurationMs ?? 0) / 1000)}s）。`;
    suggestedAction = {
      kind: "tune_member",
      label: "去成员配置降推理/换快模型",
      detail: "可切到更快的模型或将 reasoningEffort 降为 low，并用 Evals 验证延迟。",
    };
  } else if (isSpinning) {
    category = "spinning";
    headline = `疑似空转：调用 ${totalToolCalls} 次工具但几乎没有有效输出。`;
    rootCause =
      "模型在工具循环中反复尝试却未能收敛，通常由提示词缺少停止条件或工具参数反复被拒引起。";
    suggestedAction = {
      kind: "promote_eval",
      label: "沉淀为回归用例并调优 Prompt",
      detail: "先将此场景沉淀为 Eval 用例，再在评测台收紧工具停止纪律。",
    };
  } else if (toolErrorSamples.length > 0) {
    category = "tool_rejection";
    headline = `关键工具调用失败（${toolErrorSamples[0]?.name}，共 ${toolErrorSamples.length} 次报错）。`;
    rootCause = `运行过程中工具 ${toolErrorSamples[0]?.name} 返回错误「${toolErrorSamples[0]?.detail}」，导致模型未能按预期推进。`;
    suggestedAction = {
      kind: "promote_eval",
      label: "沉淀为回归用例",
      detail: "将该失败输入沉淀为回归用例，防止同类工具参数或路由错误复发。",
    };
  } else if (failedChildren.length > 0) {
    category = "subrun_failure";
    headline = `下游派发的 ${failedChildren.length} 个子运行异常结束。`;
    rootCause = `子任务（${failedChildren.map((c) => `${c.agentId}: ${c.status}`).join("；")}）未成功交付，请点开下方派发树查看子运行详情。`;
    suggestedAction = {
      kind: "open_chat",
      label: "回到对话跟进重派",
      detail: "打开原对话确认子任务阻塞原因，决定换人重派或补充信息。",
    };
  } else if (focus.status === "aborted") {
    category = "aborted";
    headline = "本次运行被人工取消或因服务重启中断。";
    rootCause = errorText
      ? `中断原因：${stringifyShort(errorText, 160)}`
      : "运行未自然结束，属于主动停止或进程中断。";
    suggestedAction = {
      kind: "open_chat",
      label: "回到对话继续执行",
      detail: "如需继续该任务，可回到原对话重新触发。",
    };
  } else {
    headline = errorText
      ? `运行异常结束：${stringifyShort(errorText, 90)}`
      : `运行终态为 ${focus.status}，建议结合下方事件日志复核。`;
    rootCause = errorText || "未检测到单一明确的工具错误或超时模式，建议查看原始事件序列。";
  }

  return {
    runId: trace.focusRunId,
    status: focus.status,
    source: "heuristic",
    category,
    headline,
    rootCause,
    evidence,
    suggestedAction,
  };
}

/** Evidence-first single-run root-cause diagnosis with optional fast-LLM enrichment. */
export async function diagnoseRun(input: {
  trace: RunTraceBundle;
  events: readonly RunEventRow[];
  advisor?: AiJsonAdvisor | null;
  useAi?: boolean;
}): Promise<RunDiagnosis> {
  const base = diagnoseRunHeuristically(input);
  if (!input.useAi || !input.advisor) return base;

  const focus = findNode(input.trace.tree, input.trace.focusRunId) ?? input.trace.tree;
  const toolSnippets = Object.entries(input.trace.toolPayloads)
    .slice(0, 12)
    .map(([callId, snap]) => ({
      callId: callId.slice(0, 12),
      isError: Boolean(snap.isError),
      input: stringifyShort(snap.input, 120),
      output: stringifyShort(snap.output, 180),
    }));

  const systemPrompt =
    "You are an SRE / AI Runtime Troubleshooter compressing a raw agent run trace into ONE executive takeaway for a busy human owner. " +
    "Return ONLY strict JSON (no extra prose):\n" +
    '{"headline":"one crisp Chinese sentence naming the real root cause","rootCause":"2 concise Chinese sentences with concrete evidence",' +
    '"suggestedAction":{"kind":"promote_eval"|"tune_member"|"open_chat"|"check_provider"|"none","label":"short Chinese CTA","detail":"1 sentence why"}}';

  const userPrompt = JSON.stringify({
    runId: focus.runId,
    agentId: focus.agentId,
    modelId: focus.modelId,
    status: focus.status,
    error: focus.error,
    activeDurationMs: focus.activeDurationMs,
    humanWaitMs: focus.humanWaitMs,
    usage: focus.usage,
    skillsActivated: input.trace.skillsActivated.map((s) => s.skillName),
    failedChildren: focus.children
      .filter((c) => c.status !== "completed")
      .map((c) => ({ runId: c.runId, agentId: c.agentId, status: c.status, error: c.error })),
    toolSnippets,
    heuristicSummary: { category: base.category, headline: base.headline, evidence: base.evidence },
  });

  type LlmRunAdvice = {
    headline?: string;
    rootCause?: string;
    suggestedAction?: {
      kind?: RunDiagnosisAction["kind"];
      label?: string;
      detail?: string;
    };
  };

  const ai = await input.advisor.askJson<LlmRunAdvice>({
    systemPrompt,
    userPrompt,
    timeoutMs: 20_000,
  });
  if (!ai) return base;

  const allowedKinds = new Set<RunDiagnosisAction["kind"]>([
    "promote_eval",
    "tune_member",
    "open_chat",
    "check_provider",
    "none",
  ]);
  const nextAction =
    ai.data.suggestedAction?.kind &&
    allowedKinds.has(ai.data.suggestedAction.kind) &&
    ai.data.suggestedAction.label?.trim()
      ? {
          kind: ai.data.suggestedAction.kind,
          label: ai.data.suggestedAction.label.trim(),
          detail: ai.data.suggestedAction.detail?.trim() || base.suggestedAction.detail,
        }
      : base.suggestedAction;

  return {
    ...base,
    source: "ai",
    advisorModel: ai.modelId,
    headline: ai.data.headline?.trim() || base.headline,
    rootCause: ai.data.rootCause?.trim() || base.rootCause,
    suggestedAction: nextAction,
  };
}

/** Compress a whole TelemetrySummary window into Top 1-3 concrete attention items. */
export function buildOpsDigest(summary: TelemetrySummary): OpsAnomalyDigest {
  const items: OpsDigestItem[] = [];

  if (summary.spinningRuns.length > 0) {
    const first = summary.spinningRuns[0]!;
    items.push({
      id: "spinning",
      severity: "high",
      title: `Detected ${summary.spinningRuns.length} potential spinning run(s)`,
      detail: `Example ${first.runId.slice(0, 10)} made ${first.toolCalls} tool calls over ${Math.round((first.durationMs ?? 0) / 1000)}s with minimal output; consider capturing an eval case and tightening stop criteria.`,
      runId: first.runId,
      href: `/system/runs/${first.runId}`,
      actionLabel: "Inspect root cause",
    });
  }

  if (summary.failures.length > 0) {
    const topCause = summary.failureCauses[0];
    const latest = summary.failures[0]!;
    const totalFailed =
      summary.byAgent.reduce((acc, a) => acc + a.failed, 0) || summary.failures.length;
    items.push({
      id: "failures",
      severity: "high",
      title: `${totalFailed} failed run(s) in this window`,
      detail: topCause
        ? `Primary cause: "${topCause.cause}" (${topCause.count}x); most recent failure on member ${latest.agentId}.`
        : `Most recent failure on member ${latest.agentId} (${latest.status}).`,
      runId: latest.runId,
      href: `/system/runs/${latest.runId}`,
      actionLabel: "Diagnose failure",
    });
  }

  const badTool = summary.toolStats.find((tool) => tool.calls >= 3 && tool.errorRate >= 0.3);
  if (badTool) {
    items.push({
      id: `tool-${badTool.toolName}`,
      severity: "medium",
      title: `Elevated error rate on tool ${badTool.toolName} (${Math.round(badTool.errorRate * 100)}%)`,
      detail: `${badTool.errors} failed out of ${badTool.calls} calls in this window; inspect argument constraints or MCP connectivity.`,
      href: "/system",
      actionLabel: "Inspect tools",
    });
  }

  if (summary.qualitySignals.total > 0 && items.length < 3) {
    items.push({
      id: "quality-signals",
      severity: "medium",
      title: `Captured ${summary.qualitySignals.total} routing / clarification quality signal(s)`,
      detail: `Unasked question ${summary.qualitySignals.unaskedQuestion} · Unrouted work ${summary.qualitySignals.unroutedWork} · Corrected answer ${summary.qualitySignals.answerCorrected} — run an Eval regression pass.`,
      href: "/system/evals",
      actionLabel: "Open Evals",
    });
  }

  if (items.length === 0) {
    return {
      healthy: true,
      headline:
        summary.runs > 0
          ? `All ${summary.runs} runs in this window are healthy — no operator action needed.`
          : "No anomalies recorded in this window.",
      items: [],
    };
  }

  return {
    healthy: false,
    headline: `Surfaced the top ${items.length} attention item(s) in this window so you don't have to scan raw logs.`,
    items: items.slice(0, 3),
  };
}
