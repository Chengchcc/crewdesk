"use client";

import { useMemo } from "react";
import { t } from "@/lib/i18n";
import {
  extractHumanGateContext,
  type HumanContextNodeRun,
  type HumanGateContextItem,
} from "./human-context";

function ItemBody({ item, compact }: { item: HumanGateContextItem; compact: boolean }) {
  const maxSummary = compact ? 360 : 1200;
  const maxNotes = compact ? 280 : 900;
  const clippedSummary =
    item.summary && item.summary.length > maxSummary
      ? `${item.summary.slice(0, maxSummary)}…`
      : item.summary;
  const clippedNotes =
    item.notes && item.notes.length > maxNotes ? `${item.notes.slice(0, maxNotes)}…` : item.notes;

  return (
    <div className="space-y-1.5">
      {(item.files.length > 0 || item.metrics.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {item.files.map((f) => (
            <span
              key={`${f.label}:${f.path}`}
              className="rounded border border-(--hairline) bg-(--panel) px-1.5 py-0.5 font-mono text-[10px] text-(--info)"
              title={f.path}
            >
              {f.label}: {f.path}
            </span>
          ))}
          {item.metrics.map((m) => (
            <span
              key={`${m.label}:${m.value}`}
              className="rounded border border-(--hairline) bg-(--panel) px-1.5 py-0.5 font-mono text-[10px] text-(--mute)"
            >
              {m.label}: <span className="text-(--ink)">{m.value}</span>
            </span>
          ))}
        </div>
      )}
      {clippedSummary && (
        <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-(--ink)">
          {clippedSummary}
        </p>
      )}
      {clippedNotes && (
        <div className="rounded border border-(--hairline)/60 bg-(--panel)/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-(--mute)">
          <div className="mb-0.5 font-mono text-[10px] uppercase text-(--faint)">
            {t("Notes & suggestions")}
          </div>
          <p className="whitespace-pre-wrap">{clippedNotes}</p>
        </div>
      )}
      {!compact && item.extra.length > 0 && (
        <details className="text-[11px] text-(--mute)">
          <summary className="cursor-pointer font-mono text-[10px] text-(--faint) hover:text-(--ink)">
            {t("More fields ({count})", { count: item.extra.length })}
          </summary>
          <dl className="mt-1 space-y-1 pl-2">
            {item.extra.map((e) => (
              <div key={e.key}>
                <dt className="font-mono text-[10px] text-(--faint)">{e.key}</dt>
                <dd className="whitespace-pre-wrap text-[11px] text-(--mute)">{e.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

/** Shows completed upstream node outputs right above a workflow human gate form
 *  (verdict, target files, rework count, reviewer summary, and notes) so the
 *  person deciding never has to approve blind. */
export function HumanGateContextPanel({
  definition,
  nodeRuns,
  humanNodeId,
  compact = false,
}: {
  definition?: unknown;
  nodeRuns: ReadonlyArray<HumanContextNodeRun>;
  humanNodeId?: string;
  compact?: boolean;
}) {
  const ctx = useMemo(
    () => extractHumanGateContext(definition, nodeRuns, humanNodeId),
    [definition, nodeRuns, humanNodeId],
  );

  if (ctx.items.length === 0) return null;

  const [primary, ...others] = ctx.items;
  if (!primary) return null;

  return (
    <div className="mb-3 space-y-2 rounded-md border border-(--hairline) bg-(--canvas)/70 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-(--mute)">
          {t("Review context")}
        </span>
        <span className="rounded bg-(--panel) px-1.5 py-0.5 font-mono text-[10px] text-(--ink-strong)">
          {primary.nodeId}
        </span>
        {primary.verdict && (
          <span className="rounded border border-(--ok)/30 bg-(--ok)/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-(--ok)">
            {primary.verdict}
          </span>
        )}
        {ctx.reworkRounds > 0 && (
          <span className="rounded border border-(--primary)/30 bg-(--primary)/10 px-1.5 py-0.5 font-mono text-[10px] text-(--primary)">
            {t("Auto-reworked ×{count}", { count: ctx.reworkRounds })}
          </span>
        )}
      </div>

      <ItemBody item={primary} compact={compact} />

      {others.length > 0 && (
        <details className="border-t border-(--hairline)/60 pt-2">
          <summary className="cursor-pointer font-mono text-[10px] text-(--mute) hover:text-(--ink)">
            {t("Earlier upstream steps ({count})", { count: others.length })}
          </summary>
          <div className="mt-2 space-y-2.5">
            {others.map((item) => (
              <div key={item.nodeId} className="space-y-1 border-l-2 border-(--hairline) pl-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-(--ink-strong)">
                    {item.nodeId}
                  </span>
                  {item.verdict && (
                    <span className="rounded border border-(--hairline) bg-(--panel) px-1 py-0.5 font-mono text-[10px] text-(--mute)">
                      {item.verdict}
                    </span>
                  )}
                </div>
                <ItemBody item={item} compact={compact} />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
