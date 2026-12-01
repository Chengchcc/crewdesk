"use client";

import { AlertCircle, ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import type { LiveToolCall, TransientBlock } from "@/lib/transient-reducer";
import { cn } from "@/lib/utils";
import { LiveToolStep } from "./LiveToolStep";
import { summarizeToolSteps } from "./ReasoningTrace";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

export type LiveTraceItem =
  | { type: "thinking"; text: string }
  | { type: "tool"; call: LiveToolCall };

interface TimelineTransientTraceProps {
  msgCount: number;
  thinking: string;
  tools: readonly LiveToolCall[];
  ordered?: readonly TransientBlock[];
  /** Interleaved thinking + tool entries for THIS chronological trace cluster.
   *  When provided, details render in exact arrival order instead of grouping
   *  all thinking above all tools. */
  items?: readonly LiveTraceItem[];
  /** True for an earlier trace cluster inside an active run that already
   *  transitioned into spoken text or a HITL card — renders calm & non-pulsing
   *  so it looks identical to settled `ReasoningTrace`. */
  settled?: boolean;
  defaultOpen?: boolean;
}

/** Live trace for an active streaming run (Codex / Antigravity style):
 *  - Placed chronologically right where thinking & tool calls happened (never
 *    pulling later rounds' thinking back above earlier spoken text).
 *  - Active tail cluster shows a pulsing status line + live elapsed timer;
 *    completed inline clusters match settled `ReasoningTrace` with zero jump. */
export function TimelineTransientTrace({
  thinking,
  tools,
  ordered,
  items,
  settled = false,
  defaultOpen = false,
}: TimelineTransientTraceProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (settled) return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [settled]);

  // Build exact chronological items when caller passed `items`, else fall back
  // to legacy `ordered` + `tools` props.
  const entries: LiveTraceItem[] =
    items && items.length > 0
      ? items.filter((item) => item.type === "tool" || item.text.trim().length > 0)
      : [
          ...(ordered && ordered.length > 0
            ? ordered.filter(
                (b): b is LiveTraceItem =>
                  b.type === "tool" || (b.type === "thinking" && b.text.trim().length > 0),
              )
            : thinking.trim()
              ? [{ type: "thinking" as const, text: thinking.trim() }]
              : []),
          ...(ordered?.some((b) => b.type === "tool")
            ? []
            : tools.map((call) => ({ type: "tool" as const, call }))),
        ];

  const clusterTools = entries
    .filter((e): e is { type: "tool"; call: LiveToolCall } => e.type === "tool")
    .map((e) => e.call);
  const effectiveTools = clusterTools.length > 0 ? clusterTools : tools;
  const runningTool = [...effectiveTools].reverse().find((tool) => tool.state === "running");
  const errorCount = effectiveTools.filter((tool) => tool.state === "error").length;

  let statusLine: string;
  if (settled) {
    statusLine =
      effectiveTools.length > 0
        ? summarizeToolSteps(effectiveTools.map((tool) => tool.name))
        : t("Thought process");
  } else if (runningTool) {
    statusLine = t("Running {tool} (step {n})…", {
      tool: runningTool.activity ?? runningTool.name,
      n: effectiveTools.length,
    });
  } else if (effectiveTools.length > 0) {
    statusLine = t("Completed {n} steps, thinking…", { n: effectiveTools.length });
  } else {
    statusLine = t("Thinking…");
  }

  const hasDetails = entries.length > 0;

  return (
    <div data-slot="live-trace-bar" className="my-2 min-w-0 w-full">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          disabled={!hasDetails}
          className={cn(
            "group inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-(--panel)",
            errorCount > 0 && "text-(--err)",
          )}
        >
          {settled ? (
            <>
              {hasDetails &&
                (open ? (
                  <ChevronDown
                    size={13}
                    className="shrink-0 text-(--faint) group-hover:text-(--mute)"
                  />
                ) : (
                  <ChevronRight
                    size={13}
                    className="shrink-0 text-(--faint) group-hover:text-(--mute)"
                  />
                ))}
              {errorCount > 0 ? (
                <AlertCircle size={12} className="shrink-0 text-(--err)" />
              ) : effectiveTools.length === 0 ? (
                <Sparkles size={12} className="shrink-0 text-(--accent-violet)/80" />
              ) : null}
              <span className="truncate text-[12px] font-medium text-(--mute) group-hover:text-(--ink)">
                {statusLine}
              </span>
              {effectiveTools.length > 0 && (
                <span className="shrink-0 font-mono text-[10px] text-(--faint) tabular-nums">
                  ·{" "}
                  {effectiveTools.length === 1
                    ? t("1 step")
                    : t("{n} steps", { n: effectiveTools.length })}
                </span>
              )}
            </>
          ) : (
            <>
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full animate-pulse",
                  errorCount > 0 ? "bg-(--err)" : "bg-(--primary)",
                )}
                aria-hidden
              />
              <span className="truncate text-[12px] font-medium text-(--ink)">{statusLine}</span>
              {elapsedSec > 0 && (
                <span className="shrink-0 font-mono text-[10px] text-(--faint) tabular-nums">
                  {elapsedSec}s
                </span>
              )}
            </>
          )}
          {errorCount > 0 && (
            <span className="shrink-0 rounded bg-(--err)/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-(--err) tabular-nums">
              {t("{n} failed", { n: errorCount })}
            </span>
          )}
          {!settled &&
            hasDetails &&
            (open ? (
              <ChevronDown size={13} className="shrink-0 text-(--faint)" />
            ) : (
              <ChevronRight size={13} className="shrink-0 text-(--faint)" />
            ))}
        </CollapsibleTrigger>

        {hasDetails && (
          <CollapsibleContent>
            <div
              className={cn(
                "mt-1.5 ml-1.5 space-y-1.5 border-l pl-3 pb-1",
                settled ? "border-(--hairline)" : "border-(--primary)/35",
              )}
            >
              {entries.map((entry, i) =>
                entry.type === "thinking" ? (
                  <div
                    key={`live-think-${i}`}
                    className="rounded-md bg-(--panel)/50 px-2.5 py-1.5 text-xs italic text-(--mute) whitespace-pre-wrap"
                  >
                    {entry.text}
                  </div>
                ) : (
                  <LiveToolStep key={entry.call.callId} tool={entry.call} />
                ),
              )}
            </div>
          </CollapsibleContent>
        )}
      </Collapsible>
    </div>
  );
}
