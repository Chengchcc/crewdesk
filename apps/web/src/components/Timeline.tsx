"use client";

import type { AskQuestionInput, AskQuestionResult } from "@chengchenccc/message";
import { FileTextIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAgentList } from "@/features/agents/hooks";
import type { ArtifactMeta } from "@/lib/api";
import type { UiItem } from "@/lib/conversation-reducer";
import {
  groupTurns,
  isTurnStart,
  type MessageItem,
  type TurnSegment,
} from "@/lib/conversation-reducer";
import { renderContentBlocks } from "@/lib/render-blocks";
import { extractText, runIdOfSource } from "@/lib/timeline";
import type { TransientBubble } from "@/lib/transient-reducer";
import { cn } from "@/lib/utils";
import { ArtifactCard } from "./ArtifactCard";
import { DispatchTree } from "./DispatchTree";
import { MessageBubble } from "./MessageBubble";
import { ReasoningTrace } from "./ReasoningTrace";
import { SettledAskCard } from "./SettledAskCard";
import { TimelineApprovalCard } from "./TimelineApprovalCard";
import { TimelineMessageActions } from "./TimelineMessageActions";
import { type LiveTraceItem, TimelineTransientTrace } from "./TimelineTransientTrace";
import { AskQuestionCard } from "./workflow/AskQuestionCard";

interface TimelineProps {
  messages: UiItem[];
  conversationId: string;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  /** Transient streaming outputs — one temporary assistant bubble per
   *  active run at the end of the timeline, replaced by canonical Messages. */
  transients?: readonly TransientBubble[] | undefined;
  onResolveApproval?: (
    runId: string,
    callId: string,
    decision: "allow" | "allow_always" | "deny" | "deny_always",
  ) => void;
  /** The undo response painted locally: the AHP stream cannot carry the flag (#57). */
  onMarkUndone?: (undoneSeqs: readonly number[]) => void;
  onResolveAsk?: (runId: string, callId: string, answer: unknown) => void;
  /** Artifacts keyed by producing run id, rendered under the matching agent message. */
  artifactsByRunId?: ReadonlyMap<string, ArtifactMeta[]>;
  onPreviewArtifact?: (artifact: ArtifactMeta) => void;
  onDownloadArtifact?: (artifact: ArtifactMeta) => void;
}

interface TurnAnchor {
  id: string;
  seq: number;
  elementId: string;
  preview: string;
}

/** Split an anchored comment's display: the baked `[file Lx-y] ` prefix
 *  becomes the chip label; the rest is the comment body. (raft absorption) */
function splitAnchorText(text: string, hasAnchor: boolean): { label: string | null; text: string } {
  if (!hasAnchor) return { label: null, text };
  const m = text.match(/^\[([^\]]+)\]\s/);
  return m ? { label: m[1]!, text: text.slice(m[0].length) } : { label: null, text };
}

function synthArtifactMeta(url: string): ArtifactMeta {
  const rest = url.startsWith("artifacts://") ? url.slice("artifacts://".length) : url;
  const slash = rest.indexOf("/");
  const folder = slash === -1 ? "" : rest.slice(0, slash);
  const filename = slash === -1 ? rest : rest.slice(slash + 1);
  return { url, folder, filename, size: 0, mimeType: "", encoding: "utf8", updatedAt: 0 };
}

/** The `re:` chip — a quiet mono file reference that jumps to the artifact
 *  preview. Carried by anchored comments (raft absorption). */
function AnchorChip({
  label,
  url,
  onOpen,
}: {
  label: string;
  url: string;
  onOpen?: (artifact: ArtifactMeta) => void;
}) {
  return (
    <button
      type="button"
      title={url}
      onClick={() => onOpen?.(synthArtifactMeta(url))}
      className="mb-0.5 inline-flex max-w-full items-center gap-1 self-start rounded-full border border-(--hairline) bg-(--canvas-soft)/60 px-2 py-0.5 font-mono text-[10px] text-(--mute) transition-colors hover:border-(--primary) hover:text-(--body)"
    >
      <FileTextIcon className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  );
}

function SystemNotice({ text }: { text: string }) {
  return (
    <div className="flex justify-center py-2">
      <span className="text-[11px] text-(--mute) bg-(--canvas-soft) px-3 py-1 rounded-full">
        {text}
      </span>
    </div>
  );
}

function runIdOf(m: MessageItem): string | null {
  return runIdOfSource(m.id);
}

/** Sender grouping (IM style): consecutive messages from the same member form
 *  one cluster — only the first shows the sender marker, the last shows the
 *  timestamp. `msgIndex` is the index within `messages` (UiItem[]); notices
 *  are skipped — we find the nearest content message each side. */
function senderGroupBounds(
  messages: UiItem[],
  msgIndex: number,
): { showSender: boolean; isFirst: boolean; isLast: boolean } {
  const item = messages[msgIndex]!;
  if (item.kind !== "message") return { showSender: false, isFirst: false, isLast: false };
  const key = (m: MessageItem) => `${m.sender.kind}:${m.sender.memberId}`;
  const same = (a: MessageItem, b: MessageItem) => key(a) === key(b);
  let prevSame = false;
  for (let i = msgIndex - 1; i >= 0; i--) {
    const prev = messages[i]!;
    if (prev.kind !== "message") continue;
    prevSame = same(prev, item);
    break;
  }
  let nextSame = false;
  for (let i = msgIndex + 1; i < messages.length; i++) {
    const next = messages[i]!;
    if (next.kind !== "message") continue;
    nextSame = same(next, item);
    break;
  }
  const isFirst = !prevSame;
  const isLast = !nextSame;
  return { showSender: isFirst, isFirst, isLast };
}

// ── Segment helpers ──

function segmentId(seg: TurnSegment): string {
  if (seg.kind === "turn") return seg.id;
  if (seg.kind === "single") return seg.item.id;
  return seg.id; // notice
}

/** A turn starts at each user (human) message. A turn spans that user message
 *  plus every following assistant/system segment up to (but not including) the
 *  next user message. System notices never start turns; see isTurnStart. */

function extractAnchors(segments: TurnSegment[]): TurnAnchor[] {
  const anchors: TurnAnchor[] = [];
  let turnNum = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (isTurnStart(segments, i)) {
      turnNum++;
      const id = segmentId(seg);
      const raw =
        seg.kind === "single"
          ? extractText(seg.item.content)
          : seg.kind === "turn" && seg.conclusion
            ? extractText(seg.conclusion.content)
            : "";
      const preview = raw.replace(/\s+/g, " ").trim().slice(0, 64);
      anchors.push({ id: `turn-${id}`, seq: turnNum, elementId: `turn-${id}`, preview });
    }
  }
  return anchors;
}

export function Timeline({
  messages,
  conversationId,
  scrollContainerRef,
  transients,
  onResolveApproval,
  onMarkUndone,
  onResolveAsk,
  artifactsByRunId,
  onPreviewArtifact,
  onDownloadArtifact,
}: TimelineProps) {
  const segments = useMemo(() => groupTurns(messages), [messages]);
  const anchors = useMemo(() => extractAnchors(segments), [segments]);
  // In 1:1 sessions (single agent), hide repetitive agent name headers on every
  // turn for Antigravity-level reading density; only show lightweight sender
  // labels when multiple distinct agents speak in the same conversation.
  const hasMultipleAgents = useMemo(() => {
    const ids = new Set<string>();
    for (const item of messages) {
      if (item.kind === "message" && item.sender.kind === "agent") {
        ids.add(item.sender.agentId ?? item.sender.memberId);
      }
    }
    return ids.size > 1;
  }, [messages]);
  const { data: agents } = useAgentList();
  const agentNameById = useMemo(
    () => new Map((agents ?? []).map((a) => [a.id, a.name] as const)),
    [agents],
  );
  const resolveSenderName = useCallback(
    (sender: MessageItem["sender"]): string => {
      const id = sender.agentId ?? sender.memberId;
      return sender.displayName ?? agentNameById.get(id) ?? id;
    },
    [agentNameById],
  );
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (anchors.length === 0) return;
    const ids = new Set(anchors.map((a) => a.elementId));
    observerRef.current?.disconnect();
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveAnchor(visible[0]!.target.id);
        }
      },
      { rootMargin: "-10% 0px -80% 0px" },
    );
    for (const el of document.querySelectorAll("[id^='turn-']")) {
      if (ids.has(el.id)) obs.observe(el);
    }
    observerRef.current = obs;
    return () => obs.disconnect();
  }, [anchors]);

  const scrollToAnchor = useCallback(
    (elementId: string) => {
      const el = document.getElementById(elementId);
      if (!el) return;
      const container = scrollContainerRef?.current;
      if (container) {
        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const HEADER_OFFSET = 72;
        const offset = Math.max(
          0,
          elRect.top - containerRect.top + container.scrollTop - HEADER_OFFSET,
        );
        container.scrollTo({ top: offset, behavior: "smooth" });
      } else {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [scrollContainerRef],
  );

  // Build a flat render list of {seg, anchorId?, turnNum?, isFirst?}
  const renderItems = useMemo(() => {
    const items: Array<{
      seg: TurnSegment;
      anchorId?: string;
    }> = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      // Anchors carry the scroll-to-turn targets (the jump nav beside the
      // timeline); the old numbered divider row was removed with the polish.
      if (isTurnStart(segments, i)) {
        const id = segmentId(seg);
        items.push({
          seg,
          anchorId: `turn-${id}`,
        });
        continue;
      }
      items.push({ seg });
    }
    return items;
  }, [segments]);
  // Index (into renderItems) of the LAST agent message segment (either `turn` or `single`) —
  // the Regenerate affordance lives on the latest agent reply only.
  const lastAgentIdx = useMemo(() => {
    for (let i = renderItems.length - 1; i >= 0; i--) {
      const seg = renderItems[i]!.seg;
      if (seg.kind === "turn") return i;
      if (seg.kind === "single" && seg.item.sender.kind === "agent") return i;
    }
    return -1;
  }, [renderItems]);

  // When a settled ask splits one run into before/after turn segments, attach
  // run-level DispatchTree and ArtifactCards only to the run's last segment so
  // they never duplicate across the split.
  const lastTurnIdxByRunId = useMemo(() => {
    const map = new Map<string, number>();
    renderItems.forEach(({ seg }, idx) => {
      if (seg.kind !== "turn") return;
      const first = seg.rounds[0] ?? seg.conclusion;
      const last = seg.conclusion ?? seg.rounds[seg.rounds.length - 1];
      const rid = (first && runIdOf(first)) ?? (last ? runIdOf(last) : null);
      if (rid) map.set(rid, idx);
    });
    return map;
  }, [renderItems]);

  const latestUserText = useMemo(() => {
    for (let j = messages.length - 1; j >= 0; j--) {
      const prev = messages[j]!;
      if (prev.kind === "message" && prev.sender.kind === "human") {
        const txt = extractText(prev.content).trim();
        if (txt) return txt;
      }
    }
    return null;
  }, [messages]);

  return (
    <div className="flex gap-0">
      {/* Antigravity / Codex hairline turn tick rail — right edge, whisper-quiet until hovered */}
      {anchors.length > 1 && (
        <div className="relative z-10 order-2 hidden w-6 shrink-0 sm:block">
          <div className="sticky top-20 z-10 flex flex-col items-end gap-1.5 py-2 pr-0.5">
            {anchors.map((a) => {
              const active = a.elementId === activeAnchor;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => scrollToAnchor(a.elementId)}
                  aria-label={`Turn ${a.seq}${a.preview ? `: ${a.preview}` : ""}`}
                  title={`#${a.seq}${a.preview ? ` · ${a.preview}` : ""}`}
                  className="group/tick flex h-2.5 w-5 items-center justify-end py-1"
                >
                  <span
                    className={cn(
                      "block h-[2px] rounded-full transition-all duration-150",
                      active
                        ? "w-4 bg-(--primary)"
                        : "w-2 bg-(--hairline-soft) group-hover/tick:w-3.5 group-hover/tick:bg-(--mute)",
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Timeline content */}
      <div className="flex-1 min-w-0">
        <div className="mx-auto max-w-[min(48rem,100%)] w-full">
          {renderItems.map(({ seg, anchorId }, ri) => {
            if (seg.kind === "turn") {
              const first = seg.rounds[0] ?? seg.conclusion;
              const last = seg.conclusion ?? seg.rounds[seg.rounds.length - 1];
              const firstIdx = first ? messages.indexOf(first) : -1;
              const lastIdx = last ? messages.indexOf(last) : -1;
              const turnRunId = (first && runIdOf(first)) ?? (last ? runIdOf(last) : null);
              const firstBounds =
                firstIdx >= 0
                  ? senderGroupBounds(messages, firstIdx)
                  : { showSender: false, isFirst: true, isLast: false };
              const actionItem = seg.conclusion ?? last;
              const turnUndone = actionItem?.undone === true;
              const canActTurn = actionItem !== undefined && actionItem.seq >= 0 && !turnUndone;
              const turnRegen =
                ri === lastAgentIdx && actionItem?.content.state !== "streaming" && latestUserText
                  ? { prevUserText: latestUserText }
                  : null;
              const turnCopyText = seg.conclusion
                ? extractText(seg.conclusion.content)
                : last
                  ? extractText(last.content)
                  : "";
              const isLastRunSegment = !turnRunId || lastTurnIdxByRunId.get(turnRunId) === ri;
              const turnArtifacts =
                turnRunId && isLastRunSegment ? (artifactsByRunId?.get(turnRunId) ?? []) : [];

              return (
                <div
                  key={seg.id}
                  data-seq={actionItem?.seq}
                  className={cn("group relative", turnUndone && "opacity-50")}
                >
                  {actionItem ? (
                    <TimelineMessageActions
                      conversationId={conversationId}
                      item={actionItem}
                      canAct={canActTurn}
                      copyText={turnCopyText}
                      regen={turnRegen}
                      onMarkUndone={onMarkUndone}
                    >
                      <ReasoningTrace
                        segment={seg}
                        defaultOpen={false}
                        senderName={resolveSenderName(seg.sender)}
                        showSender={hasMultipleAgents && firstBounds.showSender}
                        isFirst={firstBounds.isFirst}
                        isLast={lastIdx >= 0 ? senderGroupBounds(messages, lastIdx).isLast : false}
                      />
                    </TimelineMessageActions>
                  ) : (
                    <ReasoningTrace
                      segment={seg}
                      defaultOpen={false}
                      senderName={resolveSenderName(seg.sender)}
                      showSender={hasMultipleAgents && firstBounds.showSender}
                      isFirst={firstBounds.isFirst}
                      isLast={lastIdx >= 0 ? senderGroupBounds(messages, lastIdx).isLast : false}
                    />
                  )}
                  {turnUndone && (
                    <div className="mt-0.5 text-[10px] italic text-(--mute)">↳ undone</div>
                  )}
                  {turnRunId && isLastRunSegment ? (
                    <DispatchTree conversationId={conversationId} parentRunId={turnRunId} />
                  ) : null}
                  {turnArtifacts.length > 0 && onPreviewArtifact && onDownloadArtifact && (
                    <div className="mt-2 space-y-1">
                      {turnArtifacts.map((a) => (
                        <ArtifactCard
                          key={a.url}
                          artifact={a}
                          onPreview={onPreviewArtifact}
                          onDownload={onDownloadArtifact}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            if (seg.kind === "notice") {
              return (
                <div key={seg.id}>
                  <SystemNotice text={seg.text} />
                </div>
              );
            }
            if (seg.kind === "ask") {
              return <SettledAskCard key={seg.id} ask={seg.ask} />;
            }
            // single segment: human / standalone agent (notices rendered above)
            const m = seg.item;
            const isSelf = m.sender.kind === "human";
            const isUndone = m.undone === true;
            const msgIndex = messages.indexOf(m);
            const bounds = senderGroupBounds(messages, msgIndex);
            const virt = {
              contentVisibility: "auto" as const,
              containIntrinsicSize: "auto 80px" as const,
            };
            // Skip hover actions on optimistic (seq=-1) messages - no backend target yet.
            const canAct = m.seq >= 0 && !isUndone;
            // Regen offered only on the LATEST assistant message.
            const regen =
              ri === lastAgentIdx &&
              m.sender.kind === "agent" &&
              m.content.state !== "streaming" &&
              latestUserText
                ? { prevUserText: latestUserText }
                : null;

            return (
              <div key={m.id} id={anchorId} className={anchorId ? "scroll-mt-16" : undefined}>
                <div
                  style={virt}
                  data-seq={m.seq}
                  className={`group relative ${isUndone ? "opacity-50" : ""}`}
                >
                  <TimelineMessageActions
                    conversationId={conversationId}
                    item={m}
                    canAct={canAct}
                    regen={regen}
                    onMarkUndone={onMarkUndone}
                  >
                    {(() => {
                      const split = splitAnchorText(extractText(m.content), Boolean(m.anchor));
                      return split.label !== null && m.anchor ? (
                        <AnchorChip
                          label={split.label}
                          url={m.anchor.url}
                          onOpen={onPreviewArtifact}
                        />
                      ) : null;
                    })()}
                    {m.dispatchTo ? (
                      // ADR 0070: a dispatch summary points at the WORKER'S
                      // ROOM, not at a run. That room is a conversation like
                      // any other, just not listed in the sidebar.
                      <Link
                        href={`/chat/${m.dispatchTo.conversationId}`}
                        className="mb-1 inline-flex items-center gap-1 rounded-full border border-(--line) px-2 py-0.5 text-[10px] text-(--mute) hover:text-(--fg)"
                        title="Open the room this dispatch created"
                      >
                        Open sub-conversation ↗
                      </Link>
                    ) : null}
                    {splitAnchorText(extractText(m.content), Boolean(m.anchor)).text && (
                      <MessageBubble
                        align={isSelf ? "right" : "left"}
                        name={isSelf ? undefined : resolveSenderName(m.sender)}
                        agentId={m.sender.agentId}
                        createdAt={m.content.createdAt}
                        content={splitAnchorText(extractText(m.content), Boolean(m.anchor)).text}
                        isStreaming={m.content.state === "streaming"}
                        runStatus={m.content.runStatus}
                        state={m.content.state}
                        error={m.content.error?.message}
                        showSender={!isSelf && hasMultipleAgents && bounds.showSender}
                        isFirst={bounds.isFirst}
                        isLast={bounds.isLast}
                      />
                    )}
                    {renderContentBlocks(m.content, {
                      hiddenToolNames: new Set(["todo_write"]),
                    })}
                  </TimelineMessageActions>
                  {isUndone && (
                    <div className="text-[10px] text-(--mute) italic mt-0.5">↳ undone</div>
                  )}
                  {(() => {
                    const runId = m.sender.kind === "agent" ? runIdOf(m) : null;
                    const arts = runId ? (artifactsByRunId?.get(runId) ?? []) : [];
                    if (runId === null) return null;
                    return (
                      <>
                        {/* ADR 0060 D3: what this turn dispatched, folded under
                            it. Renders nothing when the run dispatched nobody. */}
                        <DispatchTree conversationId={conversationId} parentRunId={runId} />
                        {arts.length === 0 || !onPreviewArtifact || !onDownloadArtifact ? null : (
                          <div className="mt-2 space-y-1">
                            {arts.map((a) => (
                              <ArtifactCard
                                key={a.url}
                                artifact={a}
                                onPreview={onPreviewArtifact}
                                onDownload={onDownloadArtifact}
                              />
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            );
          })}
          {transients?.map((t) => {
            const tools = t.tools ?? [];
            const ordered = t.ordered ?? [];

            // Group chronological live blocks so thinking + tools sit right
            // where they happened — never hoisting round 2's thinking back
            // above round 1's spoken text.
            type LiveSlice =
              | { kind: "trace"; items: LiveTraceItem[] }
              | { kind: "text"; text: string }
              | { kind: "ask"; ask: NonNullable<TransientBubble["ask"]> }
              | { kind: "approval"; approval: NonNullable<TransientBubble["approval"]> };

            const slices: LiveSlice[] = [];
            for (const block of ordered) {
              if (block.type === "thinking") {
                if (!block.text.trim()) continue;
                const prev = slices.at(-1);
                if (prev?.kind === "trace") prev.items.push(block);
                else slices.push({ kind: "trace", items: [block] });
              } else if (block.type === "tool") {
                const prev = slices.at(-1);
                if (prev?.kind === "trace") prev.items.push(block);
                else slices.push({ kind: "trace", items: [block] });
              } else if (block.type === "text") {
                if (!block.text.trim()) continue;
                const prev = slices.at(-1);
                if (prev?.kind === "text") prev.text += block.text;
                else slices.push({ kind: "text", text: block.text });
              } else if (block.type === "ask") {
                slices.push({ kind: "ask", ask: block.ask });
              } else if (block.type === "approval") {
                slices.push({ kind: "approval", approval: block.approval });
              }
            }

            // Fallback for callers that construct TransientBubble without `ordered`.
            if (slices.length === 0) {
              const fallbackTrace: LiveTraceItem[] = [
                ...(t.thinking.trim()
                  ? [{ type: "thinking" as const, text: t.thinking.trim() }]
                  : []),
                ...tools.map((call) => ({ type: "tool" as const, call })),
              ];
              if (fallbackTrace.length > 0) slices.push({ kind: "trace", items: fallbackTrace });
              if (t.text.trim()) slices.push({ kind: "text", text: t.text });
              if (t.approval) slices.push({ kind: "approval", approval: t.approval });
              if (t.ask) slices.push({ kind: "ask", ask: t.ask });
            }

            const hasAnyContent = slices.length > 0 || Boolean(t.error);
            const firstTextIdx = slices.findIndex((s) => s.kind === "text");

            return (
              <div key={`transient-${t.runId}`} className="group relative mt-4 space-y-1">
                {slices.map((slice, idx) => {
                  const isTail = idx === slices.length - 1;
                  if (slice.kind === "trace") {
                    const hasRunningTool = slice.items.some(
                      (item) => item.type === "tool" && item.call.state === "running",
                    );
                    const isLiveTrace = (isTail && !t.error) || hasRunningTool;
                    const traceTools = slice.items
                      .filter(
                        (item): item is { type: "tool"; call: (typeof tools)[number] } =>
                          item.type === "tool",
                      )
                      .map((item) => item.call);
                    return (
                      <TimelineTransientTrace
                        key={`transient-trace-${t.runId}-${idx}`}
                        msgCount={isTail ? 0 : 1}
                        thinking=""
                        tools={traceTools}
                        items={slice.items}
                        settled={!isLiveTrace}
                      />
                    );
                  }
                  if (slice.kind === "text") {
                    return (
                      <MessageBubble
                        key={`transient-text-${t.runId}-${idx}`}
                        align="left"
                        name={resolveSenderName(t.sender)}
                        agentId={t.sender.agentId}
                        content={slice.text}
                        isStreaming={isTail && !t.error}
                        showSender={hasMultipleAgents && idx === 0 && firstTextIdx === 0}
                        isFirst={idx === 0}
                      />
                    );
                  }
                  if (slice.kind === "approval") {
                    return (
                      <div key={`transient-approval-${t.runId}-${idx}`} className="mt-2">
                        <TimelineApprovalCard
                          runId={t.runId}
                          approval={slice.approval}
                          onResolveApproval={onResolveApproval}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={`transient-ask-${t.runId}-${idx}`} className="mt-2 p-1">
                      {slice.ask.response ? (
                        <SettledAskCard ask={slice.ask} />
                      ) : (
                        <AskQuestionCard
                          input={{
                            questions: slice.ask.questions as AskQuestionInput["questions"],
                          }}
                          draftId={{ runId: t.runId, callId: slice.ask.callId }}
                          onSubmit={(result: AskQuestionResult) =>
                            onResolveAsk?.(t.runId, slice.ask.callId, result)
                          }
                        />
                      )}
                    </div>
                  );
                })}
                {t.error && (
                  <MessageBubble
                    align="left"
                    name={resolveSenderName(t.sender)}
                    agentId={t.sender.agentId}
                    content=""
                    isStreaming={false}
                    state="error"
                    error={t.error}
                    showSender={hasMultipleAgents && slices.length === 0}
                    isFirst={slices.length === 0}
                  />
                )}
                {!hasAnyContent && (
                  <div
                    data-testid="thinking-placeholder"
                    className="flex items-center gap-1.5 px-1 py-2"
                    role="status"
                  >
                    <span className="sr-only">Agent is thinking</span>
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="size-1.5 rounded-full bg-(--mute) animate-bounce"
                        style={{ animationDelay: `${i * 150}ms` }}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
