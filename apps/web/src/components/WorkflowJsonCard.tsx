"use client";

import {
  classifyJsonFields,
  type DispatchHandoffMessage,
  type ParsedStructuredMessage,
  type WorkerReturnHandoffMessage,
  type XmlStructuredMessage,
} from "@chengchenccc/api-contract";
import {
  AlertTriangle,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Code2,
  Copy,
  FileText,
  GitBranch,
  Inbox,
  Send,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { ArtifactMarkdownCard } from "./ArtifactMarkdownCard";
import { StreamingMarkdown } from "./StreamingMarkdown";

function renderComplexValue(value: unknown, depth = 0): React.ReactNode {
  if (value === null || value === undefined) {
    return <span className="font-mono text-[11px] text-(--faint)">null</span>;
  }
  if (typeof value === "string") {
    if (value.startsWith("artifacts://") && !value.includes("\n")) {
      return <ArtifactMarkdownCard url={value} />;
    }
    return <span className="whitespace-pre-wrap break-words text-xs text-(--ink)">{value}</span>;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return (
      <span className="whitespace-pre-wrap break-words text-xs text-(--ink)">{String(value)}</span>
    );
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="font-mono text-[11px] text-(--faint)">[]</span>;
    }
    return (
      <ul className="space-y-1 pl-3.5 list-disc text-xs text-(--ink)">
        {value.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {depth < 2 ? (
              renderComplexValue(item, depth + 1)
            ) : (
              <code className="font-mono text-[11px] text-(--body)">{JSON.stringify(item)}</code>
            )}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      return <span className="font-mono text-[11px] text-(--faint)">{"{}"}</span>;
    }
    return (
      <dl className="space-y-1 rounded-lg border border-(--hairline)/70 bg-(--canvas)/50 px-2.5 py-2">
        {entries.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
            <dt className="shrink-0 font-mono text-[11px] text-(--mute)">{k}:</dt>
            <dd className="min-w-0 flex-1">
              {depth < 2 ? (
                renderComplexValue(v, depth + 1)
              ) : (
                <code className="font-mono text-[11px] text-(--body)">{JSON.stringify(v)}</code>
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span className="font-mono text-[11px] text-(--body)">{String(value)}</span>;
}

function JsonObjectBody({ data }: { data: Record<string, unknown> }) {
  const fields = useMemo(() => classifyJsonFields(data), [data]);

  return (
    <div className="space-y-2.5">
      {(fields.paths.length > 0 || fields.scalars.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {fields.paths.map((p) =>
            p.value.startsWith("artifacts://") ? (
              <span
                key={p.key}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-(--hairline) bg-(--canvas)/70 px-1.5 py-0.5 font-mono text-[11px]"
              >
                <span className="shrink-0 text-(--mute)">{p.key}:</span>
                <ArtifactMarkdownCard url={p.value} />
              </span>
            ) : (
              <span
                key={p.key}
                title={`${p.key}: ${p.value}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-(--hairline) bg-(--canvas)/70 px-2 py-1 font-mono text-[11px]"
              >
                <FileText className="size-3 shrink-0 text-(--info)" aria-hidden />
                <span className="shrink-0 text-(--mute)">{p.key}:</span>
                <span className="truncate text-(--info)">{p.value}</span>
              </span>
            ),
          )}
          {fields.scalars.map((s) => (
            <span
              key={s.key}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-(--hairline) bg-(--canvas)/55 px-2 py-1 text-[11px]"
            >
              <span className="shrink-0 font-mono text-(--mute)">{s.key}</span>
              <span className="truncate font-medium text-(--ink-strong)">{s.value}</span>
            </span>
          ))}
        </div>
      )}

      {fields.narratives.length > 0 && (
        <div className="space-y-2">
          {fields.narratives.map((n) => (
            <div
              key={n.key}
              className="rounded-lg border border-(--hairline)/70 bg-(--canvas)/45 px-3 py-2"
            >
              <div className="mb-1 font-mono text-[10px] tracking-wide text-(--faint)">{n.key}</div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-(--ink)">
                {n.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {fields.complex.length > 0 && (
        <div className="space-y-2">
          {fields.complex.map((c) => (
            <div key={c.key} className="space-y-1">
              <div className="font-mono text-[10px] tracking-wide text-(--faint)">{c.key}</div>
              {renderComplexValue(c.value)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ReferenceChip({ value }: { value: string }) {
  if (value.startsWith("artifacts://")) {
    return <ArtifactMarkdownCard url={value} />;
  }
  return (
    <span
      title={value}
      className="inline-flex max-w-full items-center rounded-md border border-(--hairline) bg-(--canvas)/70 px-2 py-0.5 font-mono text-[11px] text-(--body)"
    >
      <span className="truncate">{value}</span>
    </span>
  );
}

function toneToBadgeVariant(
  tone: "ok" | "warn" | "err" | "neutral" | undefined,
): "default" | "wait" | "destructive" | "secondary" {
  if (tone === "ok") return "default";
  if (tone === "warn") return "wait";
  if (tone === "err") return "destructive";
  return "secondary";
}

function CardHeader({
  icon,
  badges,
  copyText,
  copyTitle,
  showRaw,
  rawLabel,
  onToggleRaw,
}: {
  icon: React.ReactNode;
  badges: React.ReactNode;
  copyText: string;
  copyTitle: string;
  showRaw: boolean;
  rawLabel: string;
  onToggleRaw: () => void;
}) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    void navigator.clipboard?.writeText(copyText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-(--hairline)/70 pb-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="flex size-5 shrink-0 items-center justify-center rounded bg-(--primary)/12 text-(--primary)">
          {icon}
        </span>
        {badges}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={handleCopy}
          className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
          title={copyTitle}
        >
          {copied ? <Check className="size-3 text-(--ok)" /> : <Copy className="size-3" />}
          <span>{copied ? t("Copied") : t("Copy")}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onToggleRaw}
          className="h-6 px-1.5 font-mono text-[11px] text-(--mute) hover:text-(--ink)"
        >
          {showRaw ? t("Card view") : rawLabel}
        </Button>
      </div>
    </div>
  );
}

function DispatchXmlCard({ parsed }: { parsed: DispatchHandoffMessage }) {
  const [showRaw, setShowRaw] = useState(false);
  const [showEnv, setShowEnv] = useState(false);

  const taskTags = [parsed.task.verb, parsed.task.deliverable, parsed.task.objectKind].filter(
    (x): x is string => Boolean(x),
  );
  const hasEnv = Boolean(
    parsed.workspace || parsed.delivery || Object.keys(parsed.meta).length > 0,
  );

  return (
    <div
      data-slot="workflow-json-card"
      data-kind="xml_dispatch"
      className="w-full rounded-xl border border-(--hairline) bg-(--panel)/90 p-3.5 text-(--ink)"
    >
      <CardHeader
        icon={<Send className="size-3" aria-hidden />}
        badges={
          <>
            <Badge variant="secondary" className="text-[10px]">
              {t("Dispatch brief")}
            </Badge>
            {taskTags.length > 0 && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {taskTags.join(" · ")}
              </Badge>
            )}
            {parsed.task.reversibility && (
              <Badge
                variant={parsed.task.reversibility === "irreversible" ? "destructive" : "secondary"}
                className="font-mono text-[10px]"
              >
                {parsed.task.reversibility}
              </Badge>
            )}
            {parsed.from && (
              <span className="font-mono text-[10px] text-(--faint)">
                {t("from")} {parsed.from}
              </span>
            )}
          </>
        }
        copyText={parsed.raw}
        copyTitle={t("Copy XML")}
        showRaw={showRaw}
        rawLabel={t("Raw XML")}
        onToggleRaw={() => setShowRaw((v) => !v)}
      />

      {showRaw ? (
        <pre className="max-h-96 overflow-auto rounded-lg bg-(--canvas) p-3 font-mono text-[11px] leading-relaxed text-(--body)">
          {parsed.raw}
        </pre>
      ) : (
        <div className="space-y-3">
          {parsed.task.object && (
            <div className="text-[14px] font-medium leading-snug text-(--ink-strong)">
              {parsed.task.object}
            </div>
          )}

          {parsed.note && (
            <div className="rounded-lg border border-(--primary)/25 bg-(--primary)/8 px-3 py-2 text-xs leading-relaxed text-(--ink)">
              <span className="mr-1.5 font-mono text-[10px] uppercase tracking-wide text-(--primary)">
                {t("Note")}
              </span>
              {parsed.note}
            </div>
          )}

          {parsed.originalRequest && (
            <div className="rounded-lg border border-(--hairline)/70 bg-(--canvas)/45 px-3 py-2.5">
              <div className="mb-1 font-mono text-[10px] tracking-wide text-(--faint)">
                {t("Original request")}
              </div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-(--ink)">
                {parsed.originalRequest}
              </p>
            </div>
          )}

          {parsed.slots.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] tracking-wide text-(--faint)">
                {t("Task slots")}
              </div>
              <dl className="space-y-1 rounded-lg border border-(--hairline)/70 bg-(--canvas)/50 px-3 py-2">
                {parsed.slots.map((slot, idx) => (
                  <div
                    key={`${slot.key}-${idx}`}
                    className="flex flex-col gap-0.5 sm:flex-row sm:gap-2"
                  >
                    <dt className="shrink-0 font-mono text-[11px] text-(--mute)">{slot.key}:</dt>
                    <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-(--ink)">
                      {slot.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {parsed.references.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] tracking-wide text-(--faint)">
                {t("References")}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {parsed.references.map((ref, idx) => (
                  <ReferenceChip key={`${ref}-${idx}`} value={ref} />
                ))}
              </div>
            </div>
          )}

          {parsed.frontFindings.length > 0 && (
            <div className="space-y-1">
              <div className="font-mono text-[10px] tracking-wide text-(--faint)">
                {t("Front findings")}
              </div>
              <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-(--body)">
                {parsed.frontFindings.map((finding, idx) => (
                  <li key={idx}>{finding}</li>
                ))}
              </ul>
            </div>
          )}

          {hasEnv && (
            <div className="border-t border-(--hairline)/60 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setShowEnv((v) => !v)}
                className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
              >
                {showEnv ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                <span>{t("Workspace & delivery")}</span>
              </Button>

              {showEnv && (
                <div className="mt-2 space-y-2 rounded-lg border border-(--hairline)/70 bg-(--canvas)/60 p-3 text-xs text-(--body)">
                  {parsed.workspace && (
                    <div className="space-y-1">
                      <div className="font-mono text-[10px] text-(--faint)">
                        {t("Workspace")}
                        {parsed.workspace.root ? ` · ${parsed.workspace.root}` : ""}
                      </div>
                      <p className="whitespace-pre-wrap break-words leading-relaxed">
                        {parsed.workspace.body}
                      </p>
                    </div>
                  )}
                  {parsed.delivery && (
                    <div className="space-y-1">
                      <div className="font-mono text-[10px] text-(--faint)">{t("Delivery")}</div>
                      <p className="whitespace-pre-wrap break-words leading-relaxed">
                        {parsed.delivery}
                      </p>
                    </div>
                  )}
                  {Object.keys(parsed.meta).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {Object.entries(parsed.meta).map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded border border-(--hairline) bg-(--panel)/70 px-1.5 py-0.5 font-mono text-[10px] text-(--mute)"
                        >
                          {k}={v}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function WorkerReturnCard({ parsed }: { parsed: WorkerReturnHandoffMessage }) {
  const [showRaw, setShowRaw] = useState(false);
  const [showRules, setShowRules] = useState(false);

  return (
    <div
      data-slot="workflow-json-card"
      data-kind="xml_worker_return"
      className="w-full rounded-xl border border-(--hairline) bg-(--panel)/90 p-3.5 text-(--ink)"
    >
      <CardHeader
        icon={<Inbox className="size-3" aria-hidden />}
        badges={
          <>
            <Badge variant="secondary" className="text-[10px]">
              {t("Worker handoff")}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {parsed.workerName}
            </Badge>
            <Badge
              variant={parsed.completed ? "default" : "destructive"}
              className="gap-1 text-[10px]"
            >
              {parsed.completed ? (
                <CheckCircle2 className="size-2.5" aria-hidden />
              ) : (
                <XCircle className="size-2.5" aria-hidden />
              )}
              {parsed.completed
                ? t("Completed")
                : `${t("Failed")}${parsed.failureStatus ? ` · ${parsed.failureStatus}` : ""}`}
            </Badge>
            {parsed.verification && (
              <Badge variant={toneToBadgeVariant(parsed.verification.tone)} className="text-[10px]">
                {parsed.verification.label}
              </Badge>
            )}
          </>
        }
        copyText={parsed.raw}
        copyTitle={t("Copy raw message")}
        showRaw={showRaw}
        rawLabel={t("Raw XML")}
        onToggleRaw={() => setShowRaw((v) => !v)}
      />

      {showRaw ? (
        <pre className="max-h-96 overflow-auto rounded-lg bg-(--canvas) p-3 font-mono text-[11px] leading-relaxed text-(--body)">
          {parsed.raw}
        </pre>
      ) : (
        <div className="space-y-3">
          {parsed.depthNotice && (
            <div className="flex items-start gap-2 rounded-lg border border-(--warn)/35 bg-(--warn)/10 px-3 py-2 text-xs text-(--warn)">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <p className="whitespace-pre-wrap break-words">{parsed.depthNotice}</p>
            </div>
          )}

          {parsed.body && (
            <div className="rounded-lg border border-(--hairline)/60 bg-(--canvas)/35 px-3 py-2.5">
              <StreamingMarkdown text={parsed.body} streaming={false} />
            </div>
          )}

          {parsed.artifacts.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] tracking-wide text-(--faint)">
                {t("Artifacts")}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {parsed.artifacts.map((url, idx) => (
                  <ReferenceChip key={`${url}-${idx}`} value={url} />
                ))}
              </div>
            </div>
          )}

          {parsed.plan.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] tracking-wide text-(--faint)">{t("Plan")}</div>
              <ul className="space-y-1 rounded-lg border border-(--hairline)/70 bg-(--canvas)/45 px-3 py-2 text-xs">
                {parsed.plan.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    {step.status === "done" ? (
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-(--ok)" aria-hidden />
                    ) : step.status === "in_progress" ? (
                      <CircleDot
                        className="mt-0.5 size-3.5 shrink-0 text-(--primary)"
                        aria-hidden
                      />
                    ) : (
                      <Circle className="mt-0.5 size-3.5 shrink-0 text-(--faint)" aria-hidden />
                    )}
                    <span
                      className={
                        step.status === "done"
                          ? "text-(--mute) line-through decoration-(--faint)/60"
                          : step.status === "in_progress"
                            ? "font-medium text-(--ink-strong)"
                            : "text-(--ink)"
                      }
                    >
                      {step.text}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {parsed.footerNotes.length > 0 && (
            <div className="border-t border-(--hairline)/60 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setShowRules((v) => !v)}
                className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
              >
                {showRules ? (
                  <ChevronDown className="size-3" />
                ) : (
                  <ChevronRight className="size-3" />
                )}
                <span>{t("Handoff rules")}</span>
              </Button>
              {showRules && (
                <div className="mt-2 space-y-1 rounded-lg border border-(--hairline)/70 bg-(--canvas)/60 p-2.5 text-xs leading-relaxed text-(--mute)">
                  {parsed.footerNotes.map((line, idx) => (
                    <p key={idx}>{line}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function GenericXmlCard({ parsed }: { parsed: XmlStructuredMessage }) {
  const [showRaw, setShowRaw] = useState(false);
  const verdict = useMemo(() => classifyJsonFields(parsed.data).verdict, [parsed.data]);

  return (
    <div
      data-slot="workflow-json-card"
      data-kind={parsed.kind}
      className="w-full rounded-xl border border-(--hairline) bg-(--panel)/90 p-3.5 text-(--ink)"
    >
      <CardHeader
        icon={<Code2 className="size-3" aria-hidden />}
        badges={
          <>
            <Badge variant="secondary" className="text-[10px]">
              {parsed.kind === "xml_input" ? t("XML handoff") : t("XML output")}
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px]">
              {`<${parsed.rootTag}>`}
            </Badge>
            {Object.entries(parsed.attrs).map(([k, v]) => (
              <span
                key={k}
                className="rounded border border-(--hairline) bg-(--canvas)/60 px-1.5 py-0.5 font-mono text-[10px] text-(--mute)"
              >
                {k}={v}
              </span>
            ))}
            {verdict && (
              <Badge variant={toneToBadgeVariant(verdict.tone)} className="font-mono text-[10px]">
                {verdict.key}: {verdict.value}
              </Badge>
            )}
          </>
        }
        copyText={parsed.rawXml}
        copyTitle={t("Copy XML")}
        showRaw={showRaw}
        rawLabel={t("Raw XML")}
        onToggleRaw={() => setShowRaw((v) => !v)}
      />

      {showRaw ? (
        <pre className="max-h-96 overflow-auto rounded-lg bg-(--canvas) p-3 font-mono text-[11px] leading-relaxed text-(--body)">
          {parsed.rawXml}
        </pre>
      ) : (
        <JsonObjectBody data={parsed.data} />
      )}
    </div>
  );
}

type JsonStructuredMessage = Extract<
  ParsedStructuredMessage,
  { kind: "workflow_input" | "json_input" | "json_output" }
>;

function JsonStructuredCard({ parsed }: { parsed: JsonStructuredMessage }) {
  const [showRaw, setShowRaw] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [showSchema, setShowSchema] = useState(false);

  const payload = parsed.kind === "workflow_input" ? parsed.input : parsed.data;
  const verdict = useMemo(() => classifyJsonFields(payload).verdict, [payload]);
  const prettyJson = useMemo(() => {
    try {
      return JSON.stringify(payload, null, 2);
    } catch {
      return parsed.rawJson;
    }
  }, [payload, parsed.rawJson]);

  const badgeLabel =
    parsed.kind === "workflow_input"
      ? t("Workflow input")
      : parsed.kind === "json_input"
        ? t("Structured input")
        : t("Workflow output");

  const Icon =
    parsed.kind === "workflow_input" ? GitBranch : parsed.kind === "json_input" ? Send : Braces;

  return (
    <div
      data-slot="workflow-json-card"
      data-kind={parsed.kind}
      className="w-full rounded-xl border border-(--hairline) bg-(--panel)/90 p-3.5 text-(--ink)"
    >
      <CardHeader
        icon={<Icon className="size-3" aria-hidden />}
        badges={
          <>
            <Badge variant="secondary" className="text-[10px]">
              {badgeLabel}
            </Badge>
            {verdict && (
              <Badge variant={toneToBadgeVariant(verdict.tone)} className="font-mono text-[10px]">
                {verdict.key}: {verdict.value}
              </Badge>
            )}
          </>
        }
        copyText={prettyJson}
        copyTitle={t("Copy JSON")}
        showRaw={showRaw}
        rawLabel={t("Raw JSON")}
        onToggleRaw={() => setShowRaw((v) => !v)}
      />

      {showRaw ? (
        <pre className="max-h-96 overflow-auto rounded-lg bg-(--canvas) p-3 font-mono text-[11px] leading-relaxed text-(--body)">
          {parsed.kind === "workflow_input" ? parsed.raw : prettyJson}
        </pre>
      ) : (
        <div className="space-y-3">
          <JsonObjectBody data={payload} />

          {parsed.kind === "workflow_input" && parsed.retryNote && (
            <div className="flex items-start gap-2 rounded-lg border border-(--warn)/35 bg-(--warn)/10 px-3 py-2 text-xs text-(--warn)">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <p className="whitespace-pre-wrap break-words">{parsed.retryNote}</p>
            </div>
          )}

          {parsed.kind === "workflow_input" && (parsed.instructions || parsed.outputSchema) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-(--hairline)/60 pt-2">
              {parsed.instructions && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setShowInstructions((v) => !v)}
                  className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
                >
                  {showInstructions ? (
                    <ChevronDown className="size-3" />
                  ) : (
                    <ChevronRight className="size-3" />
                  )}
                  <span>{t("Node instructions")}</span>
                </Button>
              )}
              {parsed.outputSchema && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setShowSchema((v) => !v)}
                  className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
                >
                  {showSchema ? (
                    <ChevronDown className="size-3" />
                  ) : (
                    <ChevronRight className="size-3" />
                  )}
                  <span>{t("Output schema")}</span>
                </Button>
              )}
            </div>
          )}

          {parsed.kind === "workflow_input" && showInstructions && parsed.instructions && (
            <div className="rounded-lg border border-(--hairline)/70 bg-(--canvas)/60 p-3 text-xs leading-relaxed text-(--body) whitespace-pre-wrap break-words">
              {parsed.instructions}
            </div>
          )}

          {parsed.kind === "workflow_input" && showSchema && parsed.outputSchema && (
            <pre className="max-h-60 overflow-auto rounded-lg border border-(--hairline)/70 bg-(--canvas)/60 p-2.5 font-mono text-[10px] leading-relaxed text-(--mute)">
              {JSON.stringify(parsed.outputSchema, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

/** Structured card renderer for workflow handoff JSON (`Input: {...}`, structured outputs)
 *  and XML handoffs (`<dispatch>`, worker callbacks with `<artifacts>`/`<plan>`, generic XML). */
export function WorkflowJsonCard({ parsed }: { parsed: ParsedStructuredMessage }) {
  switch (parsed.kind) {
    case "xml_dispatch":
      return <DispatchXmlCard parsed={parsed} />;
    case "xml_worker_return":
      return <WorkerReturnCard parsed={parsed} />;
    case "xml_input":
    case "xml_output":
      return <GenericXmlCard parsed={parsed} />;
    case "workflow_input":
    case "json_input":
    case "json_output":
      return <JsonStructuredCard parsed={parsed} />;
  }
}
