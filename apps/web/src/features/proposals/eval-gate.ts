import type { EvalRunRow } from "@/lib/api";

export type ProposalReasoningEffort = "none" | "low" | "high" | "max";

export interface AgentProposalKnobs {
  modelOverride?: string;
  reasoningEffort?: ProposalReasoningEffort;
  promptOverride?: string;
}

export interface AutoTuneGateEvidence {
  source?: string;
  evalRunId?: string;
  candidatePassRate?: number;
  baselinePassRate?: number;
}

export interface ProposalGateSummary {
  gateRun: EvalRunRow | null;
  baselineRun: EvalRunRow | null;
  /** Candidate pass rate minus baseline pass rate, when both are completed. */
  deltaPassRate: number | null;
  /** True when the completed gate run scored strictly below baseline (or failed with no baseline). */
  regressed: boolean;
}

const GATE_LABEL_PREFIX = "proposal-gate:";

/** Stable `eval_runs.label` tag linking a regression run back to the exact Proposal it verified. */
export function proposalGateLabel(proposalId: string): string {
  return `${GATE_LABEL_PREFIX}${proposalId}`;
}

export function isProposalGateLabel(label: string | null | undefined): boolean {
  return (
    typeof label === "string" && (label === "proposal-gate" || label.startsWith(GATE_LABEL_PREFIX))
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

/** Extract runnable eval overrides from an `agent_config` Proposal payload (both flat
 *  auto-tune/rewind payloads and nested `runtime_config` payloads from `agent_write`). */
export function extractAgentProposalKnobs(payload: unknown): AgentProposalKnobs {
  const obj = asRecord(payload);
  if (!obj) return {};
  const runtime = asRecord(obj.runtime_config);
  const modelOverride =
    typeof obj.model === "string" && obj.model.trim()
      ? obj.model.trim()
      : typeof runtime?.model === "string" && runtime.model.trim()
        ? runtime.model.trim()
        : undefined;
  const rawEffort = obj.reasoningEffort ?? runtime?.reasoning_effort;
  const reasoningEffort: ProposalReasoningEffort | undefined =
    rawEffort === "none" || rawEffort === "low" || rawEffort === "high" || rawEffort === "max"
      ? rawEffort
      : undefined;
  const promptOverride = typeof obj.soul === "string" && obj.soul.trim() ? obj.soul : undefined;

  return {
    ...(modelOverride ? { modelOverride } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(promptOverride ? { promptOverride } : {}),
  };
}

/** Read optional `_autoTune` verification metadata attached by `autoTuneEvalRun` or `proposeForkKnobs`. */
export function extractAutoTuneGateEvidence(payload: unknown): AutoTuneGateEvidence | null {
  const obj = asRecord(payload);
  const meta = asRecord(obj?._autoTune);
  if (!meta) return null;
  const source = typeof meta.source === "string" ? meta.source : undefined;
  const evalRunId = typeof meta.evalRunId === "string" ? meta.evalRunId : undefined;
  const candidatePassRate =
    typeof meta.candidatePassRate === "number" ? meta.candidatePassRate : undefined;
  const baselinePassRate =
    typeof meta.baselinePassRate === "number" ? meta.baselinePassRate : undefined;
  if (!source && !evalRunId && candidatePassRate === undefined) return null;
  return { source, evalRunId, candidatePassRate, baselinePassRate };
}

/** Find the newest gate run for `proposalId` and the newest completed non-gate baseline run. */
export function selectProposalGateRuns(
  runs: readonly EvalRunRow[],
  proposalId: string,
): ProposalGateSummary {
  const expectedLabel = proposalGateLabel(proposalId);
  const sorted = [...runs].sort((a, b) => b.createdAt - a.createdAt);
  const gateRun = sorted.find((r) => r.label === expectedLabel) ?? null;
  const baselineRun =
    sorted.find(
      (r) =>
        r.status === "completed" &&
        r.summary !== null &&
        !isProposalGateLabel(r.label) &&
        r.evalRunId !== gateRun?.evalRunId,
    ) ?? null;

  const gatePass = gateRun?.status === "completed" ? (gateRun.summary?.passRate ?? null) : null;
  const basePass = baselineRun?.summary?.passRate ?? null;
  const deltaPassRate = gatePass !== null && basePass !== null ? gatePass - basePass : null;
  const regressed =
    gatePass !== null && (basePass !== null ? gatePass + 1e-9 < basePass : gatePass < 1);

  return { gateRun, baselineRun, deltaPassRate, regressed };
}
