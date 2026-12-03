"use client";

import {
  AlertTriangle,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  GitBranch,
  Send,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { classifyJsonFields, type ParsedStructuredMessage } from "@/lib/workflow-json-message";

function renderComplexValue(value: unknown, depth = 0): React.ReactNode {
  if (value === null || value === undefined) {
    return <span className="font-mono text-[11px] text-(--faint)">null</span>;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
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
        <div className="flex flex-wrap gap-1.5">
          {fields.paths.map((p) => (
            <span
              key={p.key}
              title={`${p.key}: ${p.value}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-(--hairline) bg-(--canvas)/70 px-2 py-1 font-mono text-[11px]"
            >
              <FileText className="size-3 shrink-0 text-(--info)" aria-hidden />
              <span className="shrink-0 text-(--mute)">{p.key}:</span>
              <span className="truncate text-(--info)">{p.value}</span>
            </span>
          ))}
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

/** Structured card renderer for workflow handoff inputs (`Input: {...}`) and
 *  structured JSON outputs so ledger turns read cleanly instead of raw JSON walls. */
export function WorkflowJsonCard({ parsed }: { parsed: ParsedStructuredMessage }) {
  const [showRaw, setShowRaw] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [showSchema, setShowSchema] = useState(false);
  const [copied, setCopied] = useState(false);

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

  const verdictVariant =
    verdict?.tone === "ok"
      ? "default"
      : verdict?.tone === "warn"
        ? "wait"
        : verdict?.tone === "err"
          ? "destructive"
          : "secondary";

  function handleCopy() {
    void navigator.clipboard?.writeText(prettyJson).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div
      data-slot="workflow-json-card"
      data-kind={parsed.kind}
      className="w-full rounded-xl border border-(--hairline) bg-(--panel)/90 p-3.5 text-(--ink)"
    >
      {/* Header strip */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-(--hairline)/70 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-5 shrink-0 items-center justify-center rounded bg-(--primary)/12 text-(--primary)">
            <Icon className="size-3" aria-hidden />
          </span>
          <Badge variant="secondary" className="text-[10px]">
            {badgeLabel}
          </Badge>
          {verdict && (
            <Badge variant={verdictVariant} className="font-mono text-[10px]">
              {verdict.key}: {verdict.value}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleCopy}
            className="h-6 gap-1 px-1.5 text-[11px] text-(--mute) hover:text-(--ink)"
            title={t("Copy JSON")}
          >
            {copied ? <Check className="size-3 text-(--ok)" /> : <Copy className="size-3" />}
            <span>{copied ? t("Copied") : t("Copy")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setShowRaw((v) => !v)}
            className="h-6 px-1.5 font-mono text-[11px] text-(--mute) hover:text-(--ink)"
          >
            {showRaw ? t("Card view") : t("Raw JSON")}
          </Button>
        </div>
      </div>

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
