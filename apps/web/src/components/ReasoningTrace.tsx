"use client";

import { hasDedicatedEvent } from "@chengchenccc/api-contract";
import { AlertCircle, ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { useState } from "react";
import type { TurnSegment } from "@/lib/conversation-reducer";
import { t } from "@/lib/i18n";
import { collectToolResults } from "@/lib/render-blocks";
import { extractText } from "@/lib/timeline";
import { cn } from "@/lib/utils";
import { Markdown } from "./Markdown";
import { MessageBubble } from "./MessageBubble";
import { ToolStep } from "./ToolStep";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

interface ThinkingBlock {
  type: "thinking";
  text: string;
}

interface ToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: unknown;
}

type TraceStep =
  | { kind: "thinking"; key: string; text: string }
  | { kind: "narrative"; key: string; text: string }
  | { kind: "tool"; key: string; tool: ToolUseBlock };

type ChronologicalSlice =
  | { kind: "trace"; key: string; steps: TraceStep[] }
  | {
      kind: "reply";
      id: string;
      text: string;
      createdAt?: number;
      isStreaming?: boolean;
    };

/** Codex / Antigravity semantic summary of tool calls in a turn:
 *  groups reads/searches, edits/writes, commands, web lookups, and other calls
 *  into a concise human-readable line (e.g. "Explored 3 files · ran 1 command"). */
export function summarizeToolSteps(toolNames: readonly string[]): string {
  if (toolNames.length === 0) return "";
  let reads = 0;
  let edits = 0;
  let cmds = 0;
  let web = 0;
  let other = 0;
  for (const raw of toolNames) {
    const n = raw.toLowerCase();
    if (
      n.includes("read") ||
      n.includes("grep") ||
      n.includes("glob") ||
      n.includes("search") ||
      n.includes("list") ||
      n.includes("ls") ||
      n.includes("tree") ||
      n.includes("query") ||
      n.includes("history_")
    ) {
      reads++;
    } else if (
      n.includes("edit") ||
      n.includes("write") ||
      n.includes("patch") ||
      n.includes("save")
    ) {
      edits++;
    } else if (
      n.includes("bash") ||
      n.includes("exec") ||
      n.includes("eval") ||
      n.includes("shell") ||
      n.includes("run")
    ) {
      cmds++;
    } else if (
      n.includes("web") ||
      n.includes("fetch") ||
      n.includes("http") ||
      n.includes("browser")
    ) {
      web++;
    } else {
      other++;
    }
  }
  const parts: string[] = [];
  if (reads > 0)
    parts.push(reads === 1 ? t("Explored 1 item") : t("Explored {n} items", { n: reads }));
  if (edits > 0) parts.push(edits === 1 ? t("edited 1 file") : t("edited {n} files", { n: edits }));
  if (cmds > 0) parts.push(cmds === 1 ? t("ran 1 command") : t("ran {n} commands", { n: cmds }));
  if (web > 0)
    parts.push(web === 1 ? t("checked 1 web source") : t("checked {n} web sources", { n: web }));
  if (other > 0) {
    parts.push(
      parts.length === 0
        ? other === 1
          ? t("Ran 1 tool")
          : t("Ran {n} tools", { n: other })
        : other === 1
          ? t("1 other step")
          : t("{n} other steps", { n: other }),
    );
  }
  const joined = parts.join(", ");
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function TraceClusterDrawer({
  steps,
  resultMap,
  defaultOpen,
  className,
}: {
  steps: readonly TraceStep[];
  resultMap: Map<string, { content: string; isError?: boolean }>;
  defaultOpen: boolean;
  className?: string;
}) {
  const [openTrace, setOpenTrace] = useState(defaultOpen);
  const toolNames: string[] = [];
  let errorCount = 0;
  let thinkingCount = 0;
  for (const step of steps) {
    if (step.kind === "thinking") {
      thinkingCount++;
    } else if (step.kind === "tool") {
      toolNames.push(step.tool.name);
      if (resultMap.get(step.tool.id)?.isError) errorCount++;
    }
  }
  const toolCount = toolNames.length;
  const summaryLabel = toolCount > 0 ? summarizeToolSteps(toolNames) : t("Thought process");

  return (
    <div data-slot="reasoning-trace-drawer" className={cn("min-w-0 w-full", className)}>
      <Collapsible open={openTrace} onOpenChange={setOpenTrace}>
        <CollapsibleTrigger
          className={cn(
            "group inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-(--panel)",
            errorCount > 0 && "text-(--err)",
          )}
        >
          {openTrace ? (
            <ChevronDown size={13} className="shrink-0 text-(--faint) group-hover:text-(--mute)" />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-(--faint) group-hover:text-(--mute)" />
          )}
          {errorCount > 0 ? (
            <AlertCircle size={12} className="shrink-0 text-(--err)" />
          ) : thinkingCount > 0 && toolCount === 0 ? (
            <Sparkles size={12} className="shrink-0 text-(--accent-violet)/80" />
          ) : null}
          <span className="truncate text-[12px] font-medium text-(--mute) group-hover:text-(--ink)">
            {summaryLabel}
          </span>
          {toolCount > 0 && (
            <span className="shrink-0 font-mono text-[10px] text-(--faint) tabular-nums">
              · {toolCount === 1 ? t("1 step") : t("{n} steps", { n: toolCount })}
            </span>
          )}
          {errorCount > 0 && (
            <span
              data-testid="trace-error-count"
              className="shrink-0 rounded bg-(--err)/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-(--err) tabular-nums"
            >
              {t("{n} failed", { n: errorCount })}
            </span>
          )}
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="mt-1.5 ml-1.5 space-y-1.5 border-l border-(--hairline) pl-3 pb-1">
            {steps.map((step) => {
              if (step.kind === "thinking") {
                return (
                  <div
                    key={step.key}
                    className="rounded-md bg-(--panel)/50 px-2.5 py-1.5 text-xs text-(--mute)"
                  >
                    <Markdown text={step.text} tone="muted" />
                  </div>
                );
              }
              if (step.kind === "narrative") {
                return (
                  <div key={step.key} className="px-1 text-xs text-(--body)">
                    <Markdown text={step.text} tone="muted" />
                  </div>
                );
              }
              return (
                <ToolStep
                  key={step.key}
                  name={step.tool.name}
                  input={step.tool.input}
                  result={resultMap.get(step.tool.id)}
                />
              );
            })}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** Per-turn reasoning trace (Codex / Antigravity chronological anatomy):
 *  - Preserves exact chronological interleaving of thinking, tool calls, and
 *    user-facing replies across multi-round turns (matches live streaming 1:1).
 *  - Consecutive thinking + tool steps between spoken replies fold into a
 *    whisper-quiet collapsible trace bar sitting directly above the reply that
 *    followed them.
 *  - Tools with a dedicated surface event (`todo_write`, `ask_question`) stay
 *    outside this generic trace so they are never duplicated or buried. */
export function ReasoningTrace({
  segment,
  defaultOpen = false,
  showSender = false,
  isFirst = true,
  isLast = false,
  senderName,
}: {
  segment: Extract<TurnSegment, { kind: "turn" }>;
  defaultOpen?: boolean;
  showSender?: boolean;
  isFirst?: boolean;
  isLast?: boolean;
  senderName?: string;
}) {
  const { rounds, conclusion, sender } = segment;
  const allMessages = [...rounds, ...(conclusion ? [conclusion] : [])];

  // Cross-message tool_result aggregation (rounds + conclusion).
  const resultMap = new Map<string, { content: string; isError?: boolean }>();
  for (const m of allMessages) {
    const blocks = m.content.blocks;
    if (Array.isArray(blocks)) collectToolResults(blocks, resultMap);
  }

  const name = senderName ?? sender.displayName ?? sender.memberId;

  // Walk assistant messages in exact chronological order, grouping consecutive
  // thinking/tool steps into inline trace slices right where they occurred.
  const slices: ChronologicalSlice[] = [];
  const pushTraceStep = (step: TraceStep) => {
    const prev = slices.at(-1);
    if (prev?.kind === "trace") {
      prev.steps.push(step);
    } else {
      slices.push({ kind: "trace", key: `trace:${step.key}`, steps: [step] });
    }
  };

  for (const m of allMessages) {
    if (m.content.role === "tool") continue;
    const blocks = Array.isArray(m.content.blocks) ? m.content.blocks : [];
    const visibleTools = blocks.filter(
      (b): b is ToolUseBlock => b.type === "tool_use" && !!b.id && !hasDedicatedEvent(b.name),
    );
    const hasToolUse = visibleTools.length > 0;
    const narrative = (
      extractText(m.content) ||
      blocks
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join(" ")
    ).trim();

    if (hasToolUse) {
      // Preserve exact intra-message order of thinking / text / tool_use blocks.
      blocks.forEach((b, bi) => {
        if (b.type === "thinking" && typeof b.text === "string" && b.text.trim()) {
          pushTraceStep({ kind: "thinking", key: `${m.id}:think:${bi}`, text: b.text });
        } else if (b.type === "tool_use" && b.id && !hasDedicatedEvent(b.name)) {
          pushTraceStep({ kind: "tool", key: `${m.id}:tool:${b.id}`, tool: b });
        }
      });
      if (narrative) {
        pushTraceStep({ kind: "narrative", key: `${m.id}:narrative`, text: narrative });
      }
      continue;
    }

    // Non-tool assistant message: any thinking blocks sit in the trace slice
    // immediately above this message's visible prose reply.
    blocks.forEach((b, bi) => {
      if (b.type === "thinking" && typeof (b as ThinkingBlock).text === "string") {
        const text = (b as ThinkingBlock).text;
        if (text.trim()) {
          pushTraceStep({ kind: "thinking", key: `${m.id}:think:${bi}`, text });
        }
      }
    });

    if (narrative) {
      slices.push({
        kind: "reply",
        id: m.id,
        text: narrative,
        createdAt: m.content.createdAt,
        isStreaming: m.content.state === "streaming",
      });
    }
  }

  // Fallback: if every round carried tool calls and there was no standalone
  // text reply, promote the last narrative so the user still sees an answer.
  const hasVisibleReply = slices.some((s) => s.kind === "reply");
  if (!hasVisibleReply) {
    for (let si = slices.length - 1; si >= 0; si--) {
      const slice = slices[si]!;
      if (slice.kind !== "trace") continue;
      const narIdx = slice.steps.findLastIndex((st) => st.kind === "narrative");
      if (narIdx >= 0) {
        const [nar] = slice.steps.splice(narIdx, 1);
        if (nar && nar.kind === "narrative") {
          if (slice.steps.length === 0) slices.splice(si, 1);
          slices.push({ kind: "reply", id: nar.key, text: nar.text });
        }
        break;
      }
    }
  }

  const lastReplyIdx = slices.findLastIndex((s) => s.kind === "reply");
  const lastCreatedAt =
    (lastReplyIdx >= 0 && slices[lastReplyIdx]?.kind === "reply"
      ? slices[lastReplyIdx].createdAt
      : undefined) ??
    conclusion?.content.createdAt ??
    rounds[rounds.length - 1]?.content.createdAt;
  const firstIsTrace = slices[0]?.kind === "trace";

  return (
    <div data-slot="reasoning-turn" className="min-w-0 w-full">
      {/* Optional multi-agent sender label sits once at top of the turn */}
      {showSender && name && firstIsTrace && (
        <div className={cn("text-[11px] font-medium text-(--primary)", isFirst ? "mt-5" : "mt-2")}>
          {name}
        </div>
      )}

      {slices.map((slice, idx) => {
        if (slice.kind === "trace") {
          const nextIsReply = slices[idx + 1]?.kind === "reply";
          return (
            <TraceClusterDrawer
              key={slice.key}
              steps={slice.steps}
              resultMap={resultMap}
              defaultOpen={defaultOpen}
              className={cn(
                idx === 0 ? (showSender && name ? "mt-1" : isFirst ? "mt-4" : "mt-2") : "mt-2.5",
                nextIsReply && "mb-2",
              )}
            />
          );
        }
        return (
          <MessageBubble
            key={slice.id}
            align="left"
            name={name}
            createdAt={slice.createdAt}
            content={slice.text}
            isStreaming={slice.isStreaming}
            showSender={showSender && idx === 0}
            isFirst={isFirst && idx === 0}
            isLast={isLast && idx === slices.length - 1}
          />
        );
      })}

      {/* Timestamp when a turn has trace only and no visible reply */}
      {lastReplyIdx < 0 && isLast && lastCreatedAt && (
        <div className="mt-1 font-code-sm text-code-sm text-(--faint) tabular-nums">
          {new Date(lastCreatedAt).toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })}
        </div>
      )}
    </div>
  );
}
