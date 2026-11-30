"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  GitCompare,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  EvalDiffVisualSummary,
  EvalExperimentsTrendChart,
  EvalRunVisualSummary,
} from "@/components/ops/EvalCharts";
import { EvalDiagnosisCard } from "@/components/ops/EvalDiagnosisCard";
import {
  type EvalCatalogModelOption,
  EvalExperimentDialog,
  type EvalExperimentSubmitInput,
} from "@/components/ops/EvalExperimentDialog";
import { EvalSuiteEditorDialog } from "@/components/ops/EvalSuiteEditorDialog";
import { PanelCell, PanelRow, PanelTable, StatusBadge } from "@/components/ops/kit";
import { Page, PageBody, PageHeader } from "@/components/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SubTabs } from "@/components/ui/polish";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { agentKeys, useAgentList } from "@/features/agents/hooks";
import { useModelList } from "@/features/models/hooks";
import {
  buildDefaultSuiteForm,
  type EvalSuiteForm,
  type EvalTargetKind,
  suiteToForm,
  targetDomainEditHref,
  targetDomainHref,
} from "@/features/ops/eval-form";
import {
  evalKeys,
  evalRunDetailQuery,
  evalRunDiffQuery,
  useEvalRuns,
  useEvalSuites,
} from "@/features/ops/eval-queries";
import { pendingProposalsQuery, proposalKeys } from "@/features/proposals/queries";
import { workflowKeys } from "@/features/workflow/queries";
import {
  api,
  type EvalKnobRecipeRow,
  type EvalRunRow,
  type EvalSuiteRow,
  type PendingProposalRow,
} from "@/lib/api";
import { formatDurationMs } from "@/lib/duration";
import { t } from "@/lib/i18n";

type EvalsTab = "suites" | "runs" | "diff";

const KIND_LABELS: Record<EvalTargetKind, string> = {
  agent: "Member",
  skill: "Skill",
  workflow: "Workflow",
};

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return `${Math.round(v * 100)}%`;
}

function fmtPassSummary(run: EvalRunRow | null | undefined): string {
  const s = run?.summary;
  if (!s) return "—";
  const base = `${s.passedTrials}/${s.totalTrials} (${fmtPct(s.passRate)})`;
  if (run && run.trials > 1) {
    return `${base} · pass^${run.trials} ${fmtPct(s.passPowK)}`;
  }
  return base;
}

function evalStatusLook(status: EvalRunRow["status"]) {
  if (status === "completed") return { label: "completed", shape: "●", tone: "ok" as const };
  if (status === "running") return { label: "running", shape: "◐", tone: "warn" as const };
  if (status === "budget_stopped") {
    return { label: "budget stopped", shape: "▲", tone: "warn" as const };
  }
  if (status === "cancelled") return { label: "stopped", shape: "■", tone: "muted" as const };
  return { label: "failed", shape: "✕", tone: "err" as const };
}

function diffChangeBadge(change: string) {
  if (change === "regressed") return { label: "regressed", shape: "▼", tone: "err" as const };
  if (change === "improved") return { label: "improved", shape: "▲", tone: "ok" as const };
  if (change === "unchanged_fail")
    return { label: "still failing", shape: "✕", tone: "err" as const };
  if (change === "unchanged_pass") return { label: "pass", shape: "●", tone: "ok" as const };
  return { label: change, shape: "○", tone: "muted" as const };
}

type ActualModelRefLike = {
  backendKind: string;
  modelId: string;
  harnessModel?: string;
  reasoningEffort?: string;
};

function effectiveModelLabel(ref: ActualModelRefLike): string {
  return ref.harnessModel || ref.modelId || ref.backendKind;
}

function formatActualModelRef(ref: ActualModelRefLike): string {
  const model = effectiveModelLabel(ref);
  const effort = ref.reasoningEffort ? ` · ${ref.reasoningEffort}` : "";
  const runtime =
    ref.harnessModel && ref.modelId
      ? ` (${ref.modelId})`
      : ref.backendKind
        ? ` (${ref.backendKind})`
        : "";
  return `${model}${effort}${runtime}`;
}

function detectModelDrift(
  run: EvalRunRow,
  actual: ActualModelRefLike | null | undefined,
): { drifted: boolean; requested: string; actual: string } | null {
  if (!actual) return null;
  const actualModel = effectiveModelLabel(actual);
  const actualEffort = actual.reasoningEffort ?? null;
  const modelDrift = Boolean(run.modelRef && run.modelRef !== actualModel);
  const effortDrift = Boolean(run.reasoningEffort && run.reasoningEffort !== actualEffort);
  if (!modelDrift && !effortDrift) return null;
  const requestedParts = [run.modelRef, run.reasoningEffort].filter(Boolean).join(" · ");
  const actualParts = [actualModel, actualEffort].filter(Boolean).join(" · ");
  return { drifted: true, requested: requestedParts, actual: actualParts };
}

export default function EvalsPage() {
  const searchParams = useSearchParams();
  const initialSuite = searchParams.get("suite") ?? undefined;
  const initialKindParam = searchParams.get("kind");
  const initialKind: EvalTargetKind | "__all__" =
    initialKindParam === "agent" || initialKindParam === "skill" || initialKindParam === "workflow"
      ? initialKindParam
      : "__all__";
  const initialNew = searchParams.get("new") === "1";
  const initialRef = searchParams.get("ref") ?? undefined;
  const initialName = searchParams.get("name") ?? undefined;

  const [tab, setTab] = useState<EvalsTab>(initialSuite ? "runs" : "suites");
  const [kindFilter, setKindFilter] = useState<EvalTargetKind | "__all__">(initialKind);
  const [suiteFilter, setSuiteFilter] = useState<string>(initialSuite ?? "__all__");
  const [inspectRunId, setInspectRunId] = useState<string | null>(null);
  const [baselineId, setBaselineId] = useState<string>("");
  const [candidateId, setCandidateId] = useState<string>("");

  // Experiment knob workbench dialog state
  const [runModalSuite, setRunModalSuite] = useState<EvalSuiteRow | null>(null);
  const [runSeedRun, setRunSeedRun] = useState<EvalRunRow | null>(null);
  const [runRecipeSeed, setRunRecipeSeed] = useState<EvalKnobRecipeRow | null>(null);

  // Suite editor dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorNewMode, setEditorNewMode] = useState(false);
  const [editorSuiteId, setEditorSuiteId] = useState<string | null>(null);
  const [editorInitialForm, setEditorInitialForm] = useState<EvalSuiteForm | null>(null);

  const deepLinkOpenedRef = useRef(false);
  useEffect(() => {
    if (!initialNew || deepLinkOpenedRef.current) return;
    deepLinkOpenedRef.current = true;
    const kind: EvalTargetKind = initialKind === "__all__" ? "skill" : initialKind;
    setEditorNewMode(true);
    setEditorSuiteId(null);
    setEditorInitialForm(buildDefaultSuiteForm({ kind, ref: initialRef, name: initialName }));
    setEditorOpen(true);
  }, [initialNew, initialKind, initialRef, initialName]);

  const queryClient = useQueryClient();
  const { confirm, dialog: confirmDialog } = useConfirm();

  const suitesQuery = useEvalSuites();
  const { data: agents = [] } = useAgentList();
  const modelsQuery = useModelList();
  const proposalsQuery = useQuery(pendingProposalsQuery());
  const pendingProposals = proposalsQuery.data?.proposals ?? [];
  const runsQuery = useEvalRuns({
    suiteId: suiteFilter === "__all__" ? undefined : suiteFilter,
    limit: 50,
  });
  const autoExpandedRunRef = useRef(false);
  useEffect(() => {
    const list = runsQuery.data?.runs ?? [];
    const first = list[0];
    if (tab === "runs" && first && inspectRunId === null && !autoExpandedRunRef.current) {
      autoExpandedRunRef.current = true;
      setInspectRunId(first.evalRunId);
    }
    if (tab === "diff" && list.length >= 2 && !baselineId && !candidateId) {
      setBaselineId(list[1]!.evalRunId);
      setCandidateId(list[0]!.evalRunId);
    }
  }, [tab, runsQuery.data?.runs, inspectRunId, baselineId, candidateId]);
  const detailQuery = useQuery({
    ...evalRunDetailQuery(inspectRunId ?? ""),
    enabled: inspectRunId !== null,
  });
  const diffQuery = useQuery({
    ...evalRunDiffQuery(baselineId, candidateId),
    enabled: Boolean(baselineId && candidateId && baselineId !== candidateId),
  });

  const startMutation = useMutation({
    mutationFn: (input: EvalExperimentSubmitInput) =>
      api.startEvalRun(input.suiteId, {
        label: input.label || undefined,
        modelOverride: input.modelOverride || undefined,
        promptOverride: input.promptOverride || undefined,
        reasoningEffort: input.reasoningEffort || undefined,
        proposalId: input.proposalId || undefined,
        trials: input.trials,
        maxTotalCostUsd: input.maxTotalCostUsd,
        rerunFailedFrom: input.rerunFailedFrom,
      }),
    onSuccess: (created) => {
      toast.success(t("Eval run started"));
      setRunModalSuite(null);
      setRunSeedRun(null);
      setTab("runs");
      setInspectRunId(created.evalRunId);
      void queryClient.invalidateQueries({ queryKey: evalKeys.all });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : t("Failed to start eval")),
  });

  const cancelMutation = useMutation({
    mutationFn: (evalRunId: string) => api.cancelEvalRun(evalRunId),
    onSuccess: () => {
      toast.success(t("Cancel requested"));
      void queryClient.invalidateQueries({ queryKey: evalKeys.all });
    },
  });

  const saveSuiteMutation = useMutation({
    mutationFn: (input: { suiteId: string; payload: Record<string, unknown>; summary?: string }) =>
      api.saveEvalSuite(input.suiteId, {
        ...input.payload,
        ...(input.summary ? { summary: input.summary } : {}),
      }),
    onSuccess: () => {
      toast.success(t("Eval suite saved"));
      setEditorOpen(false);
      setEditorNewMode(false);
      void queryClient.invalidateQueries({ queryKey: evalKeys.all });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : t("Invalid suite JSON")),
  });

  const deleteSuiteMutation = useMutation({
    mutationFn: (suiteId: string) => api.deleteEvalSuite(suiteId),
    onSuccess: () => {
      toast.success(t("Eval suite deleted"));
      void queryClient.invalidateQueries({ queryKey: evalKeys.all });
    },
  });

  const revertSuiteMutation = useMutation({
    mutationFn: (input: { suiteId: string; commit: string }) =>
      api.revertEvalSuite(input.suiteId, input.commit),
    onSuccess: () => {
      toast.success(t("Suite reverted"));
      setEditorOpen(false);
      void queryClient.invalidateQueries({ queryKey: evalKeys.all });
    },
  });

  const adoptModelMutation = useMutation({
    mutationFn: (input: { agentId: string; model: string }) =>
      api.updateAgent(input.agentId, { model: input.model }),
    onSuccess: (_, input) => {
      toast.success(t("Updated member model to {model}", { model: input.model }));
      void queryClient.invalidateQueries({ queryKey: agentKeys.all });
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : t("Failed to update member model")),
  });

  const adoptPromptMutation = useMutation({
    mutationFn: (input: { agentId: string; soul: string }) =>
      api.setIdentity(input.agentId, { soul: input.soul }),
    onSuccess: (_, input) => {
      toast.success(
        t("Updated SOUL prompt for {name}", { name: targetDisplayName("agent", input.agentId) }),
      );
      void queryClient.invalidateQueries({ queryKey: ["agent-identity", input.agentId] });
      void queryClient.invalidateQueries({ queryKey: agentKeys.all });
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : t("Failed to update member prompt")),
  });

  const adoptWorkflowDraftMutation = useMutation({
    mutationFn: async (input: { workflowId: string; proposal: PendingProposalRow }) => {
      const def = input.proposal.payload as Record<string, unknown>;
      await api.saveWorkflowDefinition(input.workflowId, def);
      await api.resolveProposal(input.proposal.id, "adopted");
    },
    onSuccess: (_, input) => {
      toast.success(t("Workflow draft applied to {id}", { id: input.workflowId }));
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all });
      void queryClient.invalidateQueries({ queryKey: workflowKeys.list() });
      void queryClient.invalidateQueries({ queryKey: proposalKeys.all });
      void queryClient.invalidateQueries({ queryKey: proposalKeys.pending });
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : t("Failed to apply workflow draft")),
  });

  const allSuites = suitesQuery.data?.suites ?? [];
  const suites =
    kindFilter === "__all__"
      ? allSuites
      : allSuites.filter((suite) => suite.target.kind === kindFilter);
  const runs = runsQuery.data?.runs ?? [];

  const catalogModels: EvalCatalogModelOption[] = [];
  for (const p of modelsQuery.data?.providers ?? []) {
    for (const m of p.models) {
      if (m.available === false) continue;
      catalogModels.push({
        value: `${p.id}/${m.id}`,
        label: `${p.name} · ${m.name}`,
        supportsVision: Array.isArray(m.input) && m.input.includes("image"),
      });
    }
  }

  function findPendingWorkflowProposal(workflowId: string): PendingProposalRow | null {
    return (
      pendingProposals.find((p) => p.kind === "workflow_definition" && p.targetId === workflowId) ??
      null
    );
  }

  function targetDisplayName(kind: EvalTargetKind, ref: string): string {
    if (kind === "agent") {
      return agents.find((a) => a.id === ref)?.name ?? ref;
    }
    return ref;
  }

  async function handleAdoptModel(agentId: string, model: string) {
    const name = targetDisplayName("agent", agentId);
    const ok = await confirm({
      title: t("Apply model to member"),
      description: t("Switch {name} to use {model} for future runs?", { name, model }),
      confirmText: t("Apply model"),
    });
    if (ok) adoptModelMutation.mutate({ agentId, model });
  }

  async function handleAdoptPrompt(agentId: string, soul: string) {
    const name = targetDisplayName("agent", agentId);
    const preview = soul.trim().slice(0, 180) + (soul.trim().length > 180 ? "…" : "");
    const ok = await confirm({
      title: t("Apply experimental prompt to member"),
      description: t(
        "Overwrite live SOUL.md of {name} with this experiment's prompt?\n\n{preview}",
        {
          name,
          preview,
        },
      ),
      confirmText: t("Apply prompt"),
    });
    if (ok) adoptPromptMutation.mutate({ agentId, soul });
  }

  async function handleAdoptWorkflowDraft(workflowId: string, proposal: PendingProposalRow) {
    const ok = await confirm({
      title: t("Adopt workflow draft"),
      description: t(
        "Save the pending draft as the live definition of {id} (recorded in workflow Git history)?",
        { id: workflowId },
      ),
      confirmText: t("Adopt draft"),
    });
    if (ok) adoptWorkflowDraftMutation.mutate({ workflowId, proposal });
  }

  function renderAdoptButtons(run: EvalRunRow, regressions = 0) {
    if (run.status !== "completed" || regressions > 0) return null;
    const passed = (run.summary?.passRate ?? 0) > 0;
    if (!passed) return null;

    const buttons: React.ReactNode[] = [];
    if (run.targetKind === "agent" && run.modelRef) {
      const member = agents.find((a) => a.id === run.targetRef);
      if (member && member.model !== run.modelRef) {
        buttons.push(
          <Button
            key="adopt-model"
            type="button"
            size="sm"
            disabled={adoptModelMutation.isPending}
            onClick={() => void handleAdoptModel(run.targetRef, run.modelRef!)}
          >
            <CheckCircle2 className="size-3.5" />
            {t("Apply model")}
          </Button>,
        );
      }
    }

    if (run.targetKind === "agent" && run.promptOverride) {
      buttons.push(
        <Button
          key="adopt-prompt"
          type="button"
          size="sm"
          variant={buttons.length > 0 ? "outline" : "default"}
          disabled={adoptPromptMutation.isPending}
          onClick={() => void handleAdoptPrompt(run.targetRef, run.promptOverride!)}
        >
          <CheckCircle2 className="size-3.5" />
          {t("Apply prompt")}
        </Button>,
      );
    }

    if (run.targetKind === "workflow") {
      const pending = findPendingWorkflowProposal(run.targetRef);
      if (pending) {
        buttons.push(
          <Button
            key="adopt-wf"
            type="button"
            size="sm"
            disabled={adoptWorkflowDraftMutation.isPending}
            onClick={() => void handleAdoptWorkflowDraft(run.targetRef, pending)}
          >
            <CheckCircle2 className="size-3.5" />
            {t("Adopt workflow draft")}
          </Button>,
        );
      }
    }

    return buttons.length > 0 ? buttons : null;
  }

  function openNewSuite() {
    const kind: EvalTargetKind = kindFilter === "__all__" ? "skill" : kindFilter;
    setEditorNewMode(true);
    setEditorSuiteId(null);
    setEditorInitialForm(buildDefaultSuiteForm({ kind }));
    setEditorOpen(true);
  }

  function openEditSuite(suite: EvalSuiteRow) {
    setEditorNewMode(false);
    setEditorSuiteId(suite.id);
    setEditorInitialForm(suiteToForm(suite));
    setEditorOpen(true);
  }

  function openRunModal(suite: EvalSuiteRow) {
    setRunSeedRun(null);
    setRunRecipeSeed(null);
    setRunModalSuite(suite);
  }

  function openTuneModal(run: EvalRunRow, recipe?: EvalKnobRecipeRow) {
    const suite = allSuites.find((s) => s.id === run.suiteId);
    if (!suite) {
      toast.error(t("Suite not found"));
      return;
    }
    setRunSeedRun(run);
    setRunRecipeSeed(recipe ?? null);
    setRunModalSuite(suite);
  }

  function quickRunRecipe(run: EvalRunRow, recipe: EvalKnobRecipeRow) {
    const hasFailed = Boolean(run.summary && run.summary.passedTrials < run.summary.totalTrials);
    startMutation.mutate({
      suiteId: run.suiteId,
      label: recipe.label,
      modelOverride: recipe.modelOverride,
      promptOverride: recipe.promptOverride,
      reasoningEffort: recipe.reasoningEffort,
      trials: run.trials,
      maxTotalCostUsd: run.maxTotalCostUsd,
      rerunFailedFrom: recipe.scope === "failed" && hasFailed ? run.evalRunId : undefined,
    });
  }

  async function handleDeleteSuite(suite: EvalSuiteRow) {
    const ok = await confirm({
      title: t("Delete eval suite"),
      description: t("Removes {id}.eval.json (recorded in local git history).", { id: suite.id }),
      confirmText: t("Delete"),
      destructive: true,
    });
    if (ok) deleteSuiteMutation.mutate(suite.id);
  }

  const tabs = [
    { key: "suites", label: t("Suites"), count: allSuites.length },
    { key: "runs", label: t("Experiments"), count: runs.length },
    { key: "diff", label: t("A/B Diff") },
  ];

  const kindFilters: Array<{ key: EvalTargetKind | "__all__"; label: string }> = [
    { key: "__all__", label: t("All") },
    { key: "agent", label: t("Member") },
    { key: "skill", label: t("Skill") },
    { key: "workflow", label: t("Workflow") },
  ];

  const runModalDraft =
    runModalSuite && runModalSuite.target.kind === "workflow"
      ? findPendingWorkflowProposal(runModalSuite.target.ref)
      : null;

  return (
    <Page>
      <PageHeader
        breadcrumb={
          <Link href="/system" className="text-(--primary) hover:underline">
            {t("Observability")}
          </Link>
        }
        kicker={t("Observability · Evals")}
        title={t("Functional Evals")}
        description={t(
          "Automated regression suites for Members, Skills, and Workflows. You can also launch or create suites directly from each Member, Skill, or Workflow page.",
        )}
        actions={
          <Button size="sm" onClick={openNewSuite}>
            <Plus />
            {t("New suite")}
          </Button>
        }
      />
      <PageBody className="space-y-5">
        <SubTabs
          items={tabs}
          active={tab}
          onChange={(k) => setTab(k === "runs" || k === "diff" ? k : "suites")}
        />

        {tab === "suites" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {kindFilters.map((f) => (
                <Button
                  key={f.key}
                  type="button"
                  size="sm"
                  variant={kindFilter === f.key ? "default" : "outline"}
                  onClick={() => setKindFilter(f.key)}
                >
                  {f.label}
                </Button>
              ))}
            </div>

            {suites.length === 0 ? (
              <EmptyState
                icon={FlaskConical}
                title={t("No eval suites yet")}
                description={t(
                  "Create a suite for a skill, workflow, or agent to measure regressions across prompt and model changes.",
                )}
              />
            ) : (
              <PanelTable
                label={t("Eval suites")}
                columns={[t("Suite"), t("Target"), t("Cases"), t("Latest result"), t("Actions")]}
              >
                {suites.map((suite) => (
                  <PanelRow key={suite.id}>
                    <PanelCell label={t("Suite")}>
                      <div className="font-medium text-(--ink-strong)">{suite.name}</div>
                      <small className="block font-mono text-[10px] text-(--mute)">
                        {suite.id}.eval.json
                        {suite.commit ? ` · ${suite.commit.slice(0, 7)}` : ""}
                      </small>
                    </PanelCell>
                    <PanelCell label={t("Target")} className="text-xs">
                      <Link
                        href={targetDomainHref(suite.target.kind, suite.target.ref)}
                        className="inline-flex items-center gap-1.5 hover:text-(--primary)"
                      >
                        <span className="rounded border border-(--hairline) px-1.5 py-0.5 font-mono text-[10px] text-(--primary)">
                          {t(KIND_LABELS[suite.target.kind])}
                        </span>
                        <span className="font-mono">
                          {targetDisplayName(suite.target.kind, suite.target.ref)}
                        </span>
                        <ArrowUpRight className="size-3 text-(--faint)" />
                      </Link>
                    </PanelCell>
                    <PanelCell label={t("Cases")} className="font-mono tabular-nums">
                      {suite.cases.length}
                    </PanelCell>
                    <PanelCell label={t("Latest result")} className="font-mono tabular-nums">
                      {fmtPassSummary(suite.latestRun)}
                    </PanelCell>
                    <PanelCell label={t("Actions")}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button size="sm" onClick={() => openRunModal(suite)}>
                          <Play className="size-3.5" />
                          {t("Run")}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openEditSuite(suite)}>
                          {t("Edit")}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title={t("Delete")}
                          onClick={() => void handleDeleteSuite(suite)}
                        >
                          <Trash2 className="size-3.5 text-(--err)" />
                        </Button>
                      </div>
                    </PanelCell>
                  </PanelRow>
                ))}
              </PanelTable>
            )}
          </div>
        )}

        {tab === "runs" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Select value={suiteFilter} onValueChange={(v) => setSuiteFilter(v ?? "__all__")}>
                <SelectTrigger size="sm" aria-label={t("Suite")}>
                  <SelectValue
                    render={(v) => {
                      if (v === "__all__") return t("All suites");
                      return allSuites.find((s) => s.id === v)?.name ?? v;
                    }}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">{t("All suites")}</SelectItem>
                  {allSuites.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {runs.length === 0 ? (
              <EmptyState
                icon={FlaskConical}
                title={t("No eval experiments yet")}
                description={t("Start an eval run from the Suites tab to record baseline metrics.")}
              />
            ) : (
              <>
                <EvalExperimentsTrendChart
                  runs={runs}
                  selectedRunId={inspectRunId}
                  onSelectRun={(id) => setInspectRunId(id)}
                />
                <PanelTable
                  label={t("Eval experiments")}
                  columns={[
                    t("Experiment"),
                    t("Status"),
                    t("Pass rate"),
                    t("P95 latency"),
                    t("Cost"),
                    t("Actions"),
                  ]}
                >
                  {runs.map((r) => (
                    <PanelRow key={r.evalRunId}>
                      <PanelCell label={t("Experiment")}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-(--ink-strong)">
                            {r.label || r.suiteId}
                          </span>
                          {r.promptOverride && (
                            <span className="rounded-full border border-(--primary)/35 bg-(--primary)/10 px-1.5 py-0.5 font-mono text-[9px] text-(--primary)">
                              Prompt
                            </span>
                          )}
                          {r.reasoningEffort && (
                            <span className="rounded-full border border-(--hairline) px-1.5 py-0.5 font-mono text-[9px] text-(--mute)">
                              {r.reasoningEffort}
                            </span>
                          )}
                        </div>
                        <small className="block font-mono text-[10px] text-(--mute)">
                          {r.suiteId} · {r.evalRunId.slice(0, 10)}
                          {r.trials > 1 ? ` · k=${r.trials}` : ""}
                          {r.modelRef ? ` · ${r.modelRef}` : ""} ·{" "}
                          {new Date(r.createdAt).toLocaleString()}
                        </small>
                      </PanelCell>
                      <PanelCell label={t("Status")}>
                        <StatusBadge look={evalStatusLook(r.status)} />
                      </PanelCell>
                      <PanelCell label={t("Pass rate")} className="font-mono tabular-nums">
                        {fmtPassSummary(r)}
                      </PanelCell>
                      <PanelCell label={t("P95 latency")} className="font-mono tabular-nums">
                        {r.summary?.p95DurationMs != null
                          ? formatDurationMs(r.summary.p95DurationMs)
                          : "—"}
                      </PanelCell>
                      <PanelCell label={t("Cost")} className="font-mono tabular-nums">
                        {r.summary ? `$${r.summary.totalCostUsd.toFixed(4)}` : "—"}
                      </PanelCell>
                      <PanelCell label={t("Actions")}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={inspectRunId === r.evalRunId ? "default" : "outline"}
                            onClick={() =>
                              setInspectRunId(inspectRunId === r.evalRunId ? null : r.evalRunId)
                            }
                          >
                            {t("Cases")}
                          </Button>
                          {r.status === "running" ? (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => cancelMutation.mutate(r.evalRunId)}
                            >
                              {t("Cancel")}
                            </Button>
                          ) : (
                            <>
                              <Button size="sm" variant="outline" onClick={() => openTuneModal(r)}>
                                <SlidersHorizontal className="size-3.5" />
                                {t("Tune & rerun")}
                              </Button>
                              {r.summary && r.summary.passedTrials < r.summary.totalTrials && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    startMutation.mutate({
                                      suiteId: r.suiteId,
                                      label: `rerun-failed:${r.evalRunId.slice(0, 8)}`,
                                      rerunFailedFrom: r.evalRunId,
                                      trials: r.trials,
                                      modelOverride: r.modelRef ?? undefined,
                                      promptOverride: r.promptOverride ?? undefined,
                                      reasoningEffort:
                                        r.reasoningEffort === "none" ||
                                        r.reasoningEffort === "low" ||
                                        r.reasoningEffort === "high" ||
                                        r.reasoningEffort === "max"
                                          ? r.reasoningEffort
                                          : undefined,
                                    })
                                  }
                                >
                                  <RotateCcw className="size-3.5" />
                                  {t("Rerun failed")}
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </PanelCell>
                    </PanelRow>
                  ))}
                </PanelTable>
              </>
            )}

            {inspectRunId && detailQuery.data && (
              <section className="space-y-4 rounded-2xl border border-(--hairline) bg-(--panel) p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-mono text-[11px] uppercase tracking-kicker text-(--primary)">
                    {t("Case results")} ·{" "}
                    {detailQuery.data.run.label || detailQuery.data.run.evalRunId.slice(0, 12)}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {detailQuery.data.run.summary && (
                      <span className="font-mono text-[11px] text-(--mute)">
                        {fmtPassSummary(detailQuery.data.run)}
                        {detailQuery.data.run.summary.cacheHitRate != null
                          ? ` · cache ${fmtPct(detailQuery.data.run.summary.cacheHitRate)}`
                          : ""}
                      </span>
                    )}
                    {renderAdoptButtons(detailQuery.data.run)}
                    <Link
                      href={targetDomainHref(
                        detailQuery.data.run.targetKind,
                        detailQuery.data.run.targetRef,
                      )}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      {t("Open target")}
                      <ArrowUpRight className="size-3.5" />
                    </Link>
                  </div>
                </div>
                {(() => {
                  const uniqueRefs = new Map<string, ActualModelRefLike>();
                  for (const cr of detailQuery.data.results) {
                    if (!cr.actualModelRef) continue;
                    const key = JSON.stringify(cr.actualModelRef);
                    if (!uniqueRefs.has(key)) uniqueRefs.set(key, cr.actualModelRef);
                  }
                  if (uniqueRefs.size === 0) return null;
                  const refs = [...uniqueRefs.values()];
                  const drift = refs
                    .map((ref) => detectModelDrift(detailQuery.data!.run, ref))
                    .find((d) => d !== null);
                  return (
                    <div
                      className={`flex flex-wrap items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-[11px] ${
                        drift
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                          : "border-(--hairline) bg-(--canvas-soft)/45 text-(--mute)"
                      }`}
                    >
                      {drift ? (
                        <>
                          <AlertTriangle className="size-3.5 shrink-0 text-amber-400" />
                          <span className="font-semibold text-amber-300">
                            {t("Model config drift detected")}
                          </span>
                          <span>
                            {t("Requested {requested}, executed {actual}", {
                              requested: drift.requested,
                              actual: drift.actual,
                            })}
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="size-3.5 shrink-0 text-(--ok)" />
                          <span className="text-(--ink-strong)">{t("Persisted model_ref")}:</span>
                          {refs.map((ref, idx) => (
                            <span
                              key={idx}
                              className="rounded-md border border-(--hairline) bg-(--panel) px-2 py-0.5 text-(--ink)"
                            >
                              {formatActualModelRef(ref)}
                            </span>
                          ))}
                        </>
                      )}
                    </div>
                  );
                })()}
                <EvalDiagnosisCard
                  run={detailQuery.data.run}
                  isRunningExperiment={startMutation.isPending}
                  onQuickRunRecipe={(recipe) => quickRunRecipe(detailQuery.data!.run, recipe)}
                  onTuneRecipe={(recipe) => openTuneModal(detailQuery.data!.run, recipe)}
                />
                <EvalRunVisualSummary
                  detail={detailQuery.data}
                  expectedCases={
                    allSuites.find((s) => s.id === detailQuery.data?.run.suiteId)?.cases.length
                  }
                />
                {detailQuery.data.run.promptOverride && (
                  <details className="rounded-xl border border-(--primary)/25 bg-(--canvas-soft)/40 px-3.5 py-2.5 text-xs">
                    <summary className="cursor-pointer font-mono text-[11px] text-(--primary)">
                      {t("View experimental Prompt / SOUL override")}
                    </summary>
                    <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-(--ink)">
                      {detailQuery.data.run.promptOverride}
                    </pre>
                  </details>
                )}
                <PanelTable
                  label={t("Case trials")}
                  columns={[t("Case"), t("Result"), t("Graders"), t("Duration"), t("Trace")]}
                >
                  {detailQuery.data.results.map((cr) => {
                    const caseDrift = detectModelDrift(detailQuery.data!.run, cr.actualModelRef);
                    return (
                      <PanelRow key={cr.resultId}>
                        <PanelCell label={t("Case")} className="font-mono text-(--ink-strong)">
                          <div>
                            {cr.caseId}
                            {detailQuery.data.run.trials > 1 ? ` #${cr.trialIndex + 1}` : ""}
                          </div>
                          {cr.actualModelRef && (
                            <small
                              className={`block text-[10px] ${
                                caseDrift ? "text-amber-400" : "text-(--faint)"
                              }`}
                            >
                              {formatActualModelRef(cr.actualModelRef)}
                            </small>
                          )}
                        </PanelCell>
                        <PanelCell label={t("Result")}>
                          <StatusBadge
                            look={
                              cr.passed
                                ? { label: "passed", shape: "●", tone: "ok" }
                                : { label: "failed", shape: "✕", tone: "err" }
                            }
                          />
                        </PanelCell>
                        <PanelCell label={t("Graders")}>
                          <div className="space-y-1 font-mono text-[11px]">
                            {cr.graderResults.map((g, gi) => (
                              <div key={gi} className={g.passed ? "text-(--mute)" : "text-(--err)"}>
                                {g.passed ? "✓" : "✕"} [{g.label}] {g.reason}
                              </div>
                            ))}
                          </div>
                        </PanelCell>
                        <PanelCell label={t("Duration")} className="font-mono tabular-nums">
                          {cr.activeDurationMs != null
                            ? formatDurationMs(cr.activeDurationMs)
                            : "—"}
                          {" · "}${cr.costUsd.toFixed(4)}
                        </PanelCell>
                        <PanelCell label={t("Trace")}>
                          {cr.runId ? (
                            <Link
                              href={`/system/runs/${cr.runId}`}
                              className="font-mono text-xs text-(--primary) hover:underline"
                            >
                              {t("Open trace")}
                            </Link>
                          ) : (
                            <span className="text-(--faint)">—</span>
                          )}
                        </PanelCell>
                      </PanelRow>
                    );
                  })}
                </PanelTable>
              </section>
            )}
          </div>
        )}

        {tab === "diff" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-(--hairline) bg-(--panel) p-4">
              <GitCompare className="size-4 text-(--primary)" />
              <Select value={baselineId} onValueChange={(v) => setBaselineId(v ?? "")}>
                <SelectTrigger size="sm" aria-label={t("Baseline")}>
                  <SelectValue
                    render={(v) => {
                      const found = runs.find((r) => r.evalRunId === v);
                      return found
                        ? `${found.label || found.suiteId} (${found.evalRunId.slice(0, 8)})`
                        : t("Select baseline run");
                    }}
                  />
                </SelectTrigger>
                <SelectContent>
                  {runs.map((r) => (
                    <SelectItem key={r.evalRunId} value={r.evalRunId}>
                      {r.label || r.suiteId} ({r.evalRunId.slice(0, 8)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="font-mono text-xs text-(--faint)">vs</span>
              <Select value={candidateId} onValueChange={(v) => setCandidateId(v ?? "")}>
                <SelectTrigger size="sm" aria-label={t("Candidate")}>
                  <SelectValue
                    render={(v) => {
                      const found = runs.find((r) => r.evalRunId === v);
                      return found
                        ? `${found.label || found.suiteId} (${found.evalRunId.slice(0, 8)})`
                        : t("Select candidate run");
                    }}
                  />
                </SelectTrigger>
                <SelectContent>
                  {runs.map((r) => (
                    <SelectItem key={r.evalRunId} value={r.evalRunId}>
                      {r.label || r.suiteId} ({r.evalRunId.slice(0, 8)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {diffQuery.data ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-(--hairline) bg-(--panel) px-4 py-3">
                  <p className="text-xs text-(--ink)">
                    {diffQuery.data.regressions > 0
                      ? t(
                          "Regressions detected ({count}). Inspect the failing traces or revert the change in its owning page.",
                          { count: diffQuery.data.regressions },
                        )
                      : diffQuery.data.improvements > 0
                        ? t(
                            "Candidate improved {count} case(s) with zero regressions. Review and apply the update on the target page.",
                            { count: diffQuery.data.improvements },
                          )
                        : t("No pass-rate regressions between baseline and candidate.")}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderAdoptButtons(diffQuery.data.candidate, diffQuery.data.regressions)}
                    <Link
                      href={targetDomainEditHref(
                        diffQuery.data.candidate.targetKind,
                        diffQuery.data.candidate.targetRef,
                      )}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      {t("Open target")}
                      <ArrowUpRight className="size-3.5" />
                    </Link>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-[12px] border border-(--hairline) bg-(--panel) px-4 py-3">
                    <div className="font-mono text-[10px] uppercase text-(--faint)">
                      {t("Pass rate delta")}
                    </div>
                    <div
                      className={`mt-1 font-mono text-lg font-semibold ${
                        diffQuery.data.deltaPassRate < 0
                          ? "text-(--err)"
                          : diffQuery.data.deltaPassRate > 0
                            ? "text-(--ok)"
                            : "text-(--ink-strong)"
                      }`}
                    >
                      {diffQuery.data.deltaPassRate >= 0 ? "+" : ""}
                      {Math.round(diffQuery.data.deltaPassRate * 100)}%
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-(--hairline) bg-(--panel) px-4 py-3">
                    <div className="font-mono text-[10px] uppercase text-(--faint)">
                      {t("Regressions / Improvements")}
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      <span className="text-(--err)">-{diffQuery.data.regressions}</span>
                      {" / "}
                      <span className="text-(--ok)">+{diffQuery.data.improvements}</span>
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-(--hairline) bg-(--panel) px-4 py-3">
                    <div className="font-mono text-[10px] uppercase text-(--faint)">
                      {t("P95 latency delta")}
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold text-(--ink-strong)">
                      {diffQuery.data.deltaP95DurationMs !== null
                        ? `${diffQuery.data.deltaP95DurationMs >= 0 ? "+" : ""}${diffQuery.data.deltaP95DurationMs}ms`
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-(--hairline) bg-(--panel) px-4 py-3">
                    <div className="font-mono text-[10px] uppercase text-(--faint)">
                      {t("Cost delta")}
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold text-(--ink-strong)">
                      {diffQuery.data.deltaCostUsd >= 0 ? "+" : ""}$
                      {diffQuery.data.deltaCostUsd.toFixed(4)}
                    </div>
                  </div>
                </div>

                <EvalDiffVisualSummary diff={diffQuery.data} />

                <PanelTable
                  label={t("Case-by-case diff")}
                  columns={[t("Case"), t("Change"), t("Baseline"), t("Candidate"), t("Traces")]}
                >
                  {diffQuery.data.cases.map((c) => (
                    <PanelRow key={c.caseId}>
                      <PanelCell label={t("Case")} className="font-mono text-(--ink-strong)">
                        {c.caseId}
                      </PanelCell>
                      <PanelCell label={t("Change")}>
                        <StatusBadge look={diffChangeBadge(c.change)} />
                      </PanelCell>
                      <PanelCell label={t("Baseline")} className="font-mono tabular-nums">
                        {fmtPct(c.baselinePassRate)}
                      </PanelCell>
                      <PanelCell label={t("Candidate")} className="font-mono tabular-nums">
                        {fmtPct(c.candidatePassRate)}
                      </PanelCell>
                      <PanelCell label={t("Traces")}>
                        <div className="flex gap-3 font-mono text-xs">
                          {c.baselineRunId && (
                            <Link
                              href={`/system/runs/${c.baselineRunId}`}
                              className="text-(--mute) hover:text-(--primary) hover:underline"
                            >
                              {t("Base")}
                            </Link>
                          )}
                          {c.candidateRunId && (
                            <Link
                              href={`/system/runs/${c.candidateRunId}`}
                              className="text-(--primary) hover:underline"
                            >
                              {t("Cand")}
                            </Link>
                          )}
                        </div>
                      </PanelCell>
                    </PanelRow>
                  ))}
                </PanelTable>
              </div>
            ) : (
              <EmptyState
                icon={GitCompare}
                title={t("Select two experiments to compare")}
                description={t(
                  "Choose a baseline and a candidate eval run above to inspect regressions, latency deltas, and cost changes.",
                )}
              />
            )}
          </div>
        )}
      </PageBody>

      <EvalExperimentDialog
        suite={runModalSuite}
        seedRun={runSeedRun}
        recipeSeed={runRecipeSeed}
        agents={agents}
        catalogModels={catalogModels}
        pendingDraft={runModalDraft}
        isPending={startMutation.isPending}
        onClose={() => {
          setRunModalSuite(null);
          setRunSeedRun(null);
          setRunRecipeSeed(null);
        }}
        onSubmit={(input) => startMutation.mutate(input)}
      />

      <EvalSuiteEditorDialog
        open={editorOpen}
        isNew={editorNewMode}
        suiteId={editorSuiteId}
        initialForm={editorInitialForm}
        saving={saveSuiteMutation.isPending}
        reverting={revertSuiteMutation.isPending}
        onClose={() => setEditorOpen(false)}
        onSave={(input) => saveSuiteMutation.mutate(input)}
        onRevert={(input) => revertSuiteMutation.mutate(input)}
      />

      {confirmDialog}
    </Page>
  );
}
