"use client";

import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GitFork,
  Link2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Wrench,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useReplayFromMessage } from "@/features/conversations/hooks";
import {
  extractReplayToolResults,
  type ReplayFrame,
  resolveRewindTarget,
} from "@/features/conversations/replay-steps";
import { useModelList } from "@/features/models/hooks";
import { t } from "@/lib/i18n";

const SPEEDS = [0.5, 1, 2, 4] as const;

interface ToolOverrideDraft {
  content: string;
  isError: boolean;
}

function frameRoleLabel(frame: ReplayFrame): string {
  if (frame.kind === "human") return t("You");
  if (frame.kind === "ask") return t("Question card");
  if (frame.kind === "notice") return t("Notice");
  if (frame.kind === "tool") {
    return frame.hasToolError ? t("Tool · error") : t("Tool result");
  }
  return frame.hadDispatch ? t("Agent · dispatched") : t("Agent");
}

export function SessionReplayBar({
  conversationId,
  frames,
  step,
  playing,
  streaming = false,
  speed,
  onStepChange,
  onPlayingChange,
  onSpeedChange,
  onExit,
}: {
  conversationId: string;
  frames: readonly ReplayFrame[];
  step: number;
  playing: boolean;
  streaming?: boolean;
  speed: number;
  onStepChange: (nextStep: number, opts?: { stream?: boolean }) => void;
  onPlayingChange: (nextPlaying: boolean) => void;
  onSpeedChange: (nextSpeed: number) => void;
  onExit: () => void;
}) {
  const router = useRouter();
  const replayMut = useReplayFromMessage();
  const [rewindOpen, setRewindOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [expandedToolKey, setExpandedToolKey] = useState<string | null>(null);
  const [toolOverrides, setToolOverrides] = useState<Record<string, ToolOverrideDraft>>({});
  const [onlyErrorTools, setOnlyErrorTools] = useState(false);
  const [knobsOpen, setKnobsOpen] = useState(false);
  const [knobModel, setKnobModel] = useState<string>("__default__");
  const [knobEffort, setKnobEffort] = useState<string>("__default__");
  const [knobPromptPatch, setKnobPromptPatch] = useState("");
  const { data: modelCatalog } = useModelList();

  const availableModels = useMemo(() => {
    const ids: string[] = [];
    for (const provider of modelCatalog?.providers ?? []) {
      for (const m of provider.models) {
        ids.push(`${provider.id}/${m.id}`);
      }
    }
    return ids;
  }, [modelCatalog]);
  const hasKnobOverride =
    knobModel !== "__default__" || knobEffort !== "__default__" || knobPromptPatch.trim() !== "";

  const total = frames.length;
  const clamped = Math.min(total, Math.max(1, step));
  const currentFrame = frames[clamped - 1] ?? null;
  const rewindTarget = resolveRewindTarget(frames, clamped);
  const editableTools = useMemo(
    () => (rewindTarget ? extractReplayToolResults(frames, rewindTarget.keptSteps) : []),
    [frames, rewindTarget],
  );
  const errorToolCount = useMemo(
    () => editableTools.filter((tr) => tr.isError).length,
    [editableTools],
  );
  const visibleTools = useMemo(
    () =>
      onlyErrorTools
        ? editableTools.filter((tr) => tr.isError || toolOverrides[tr.key])
        : editableTools,
    [onlyErrorTools, editableTools, toolOverrides],
  );
  const editedToolCount = Object.keys(toolOverrides).length;

  // Auto-advance timer when playing (waits while the active assistant reply is streaming Markdown)
  useEffect(() => {
    if (!playing || !currentFrame || streaming) return;
    if (clamped >= total) {
      onPlayingChange(false);
      return;
    }
    const baseMs = currentFrame.kind === "agent" ? 850 : currentFrame.durationMs;
    const delay = Math.max(300, Math.round(baseMs / speed));
    const timer = window.setTimeout(() => {
      onStepChange(clamped + 1, { stream: true });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [playing, streaming, currentFrame, clamped, total, speed, onStepChange, onPlayingChange]);

  // Keyboard shortcuts for smooth demos (disabled while typing in rewind dialog)
  useEffect(() => {
    if (rewindOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === " ") {
        e.preventDefault();
        if (clamped >= total && !playing) {
          onStepChange(1, { stream: true });
          onPlayingChange(true);
        } else {
          onPlayingChange(!playing);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onPlayingChange(false);
        onStepChange(Math.max(1, clamped - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onPlayingChange(false);
        onStepChange(Math.min(total, clamped + 1));
      } else if (e.key === "Escape") {
        e.preventDefault();
        onExit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rewindOpen, clamped, total, playing, onStepChange, onPlayingChange, onExit]);

  function openRewind() {
    if (!rewindTarget) return;
    onPlayingChange(false);
    setDraft(rewindTarget.initialDraft);
    setToolOverrides({});
    setKnobsOpen(false);
    setKnobModel("__default__");
    setKnobEffort("__default__");
    setKnobPromptPatch("");
    // Auto-expand the newest errored tool (or current tool step) so fixing it takes 1 click.
    const tools = extractReplayToolResults(frames, rewindTarget.keptSteps);
    const errCount = tools.filter((tr) => tr.isError).length;
    setOnlyErrorTools(tools.length > 8 && errCount > 0);
    const firstError =
      tools.find((tr) => tr.isError) ?? (currentFrame?.kind === "tool" ? tools[0] : null);
    setExpandedToolKey(firstError?.key ?? null);
    setRewindOpen(true);
  }

  function updateToolOverride(
    tool: { key: string; content: string; isError: boolean },
    patch: Partial<ToolOverrideDraft>,
  ) {
    setToolOverrides((prev) => {
      const base = prev[tool.key] ?? { content: tool.content, isError: false };
      return { ...prev, [tool.key]: { ...base, ...patch } };
    });
  }

  function resetToolOverride(key: string) {
    setToolOverrides((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function handleConfirmRewind() {
    if (!rewindTarget) return;
    const overridesList = editableTools
      .filter((tr) => toolOverrides[tr.key] !== undefined)
      .map((tr) => {
        const ov = toolOverrides[tr.key]!;
        return {
          seq: tr.seq,
          toolUseId: tr.toolUseId,
          content: ov.content,
          isError: ov.isError,
        };
      });
    const text =
      draft.trim() ||
      (overridesList.length > 0 ? t("Continue based on the corrected tool output above.") : "");
    if (!text && !(rewindTarget.isUserMessage && hasKnobOverride)) return;
    const effort =
      knobEffort === "none" || knobEffort === "low" || knobEffort === "high" || knobEffort === "max"
        ? knobEffort
        : undefined;
    replayMut.mutate(
      {
        id: conversationId,
        fromSeq: rewindTarget.fromSeq,
        editedContent: text,
        inclusive: rewindTarget.inclusive,
        ...(overridesList.length > 0 ? { toolResultOverrides: overridesList } : {}),
        ...(knobModel !== "__default__" ? { modelOverride: knobModel } : {}),
        ...(effort ? { reasoningEffort: effort } : {}),
        ...(knobPromptPatch.trim() ? { promptPatch: knobPromptPatch.trim() } : {}),
      },
      {
        onSuccess: (data) => {
          toast.success(t("Forked clean branch and started replay"));
          setRewindOpen(false);
          router.push(`/chat/${data.newConversationId}`);
        },
        onError: (err) =>
          toast.error(t("Replay failed"), {
            description: err instanceof Error ? err.message : t("Unknown error"),
          }),
      },
    );
  }

  function handleCopyDemoLink() {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/chat/${encodeURIComponent(conversationId)}?replay=1`;
    void navigator.clipboard?.writeText(url).then(
      () => {
        setCopiedLink(true);
        toast.success(t("Demo replay link copied"));
        window.setTimeout(() => setCopiedLink(false), 1800);
      },
      () => toast.error(t("Copy failed")),
    );
  }

  function cycleSpeed() {
    const idx = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
    const next = SPEEDS[(idx + 1) % SPEEDS.length] ?? 1;
    onSpeedChange(next);
  }

  const canSubmit = Boolean(
    draft.trim() || editedToolCount > 0 || (rewindTarget?.isUserMessage && hasKnobOverride),
  );

  return (
    <>
      <div className="mx-auto w-full min-w-0 max-w-[min(760px,100%)] px-4 pb-4 pt-2 sm:px-6">
        <div className="min-w-0 space-y-2.5 overflow-hidden rounded-2xl border border-(--primary)/30 bg-(--panel)/95 p-3.5 shadow-lg backdrop-blur">
          {/* Step caption + progress counter */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-(--primary)/30 bg-(--primary)/10 px-2 py-0.5 font-mono text-[10px] text-(--primary)">
                {t("Replay mode")} · {clamped}/{total}
              </span>
              {currentFrame && (
                <span className="min-w-0 truncate text-[11px] text-(--mute)">
                  <strong className="font-medium text-(--ink)">
                    {frameRoleLabel(currentFrame)}
                  </strong>
                  {": "}
                  {currentFrame.preview}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={handleCopyDemoLink}
                title={t("Copy demo replay link")}
              >
                {copiedLink ? (
                  <Check className="size-3.5 text-(--ok)" />
                ) : (
                  <Link2 className="size-3.5" />
                )}
                <span className="hidden sm:inline">{t("Demo link")}</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={onExit}
                title={t("Exit replay (Esc)")}
              >
                <X className="size-3.5" />
                <span>{t("Exit")}</span>
              </Button>
            </div>
          </div>

          {/* Fixed-width scrubber rail (scales cleanly from 2 to 2000+ steps without overflow) */}
          <div className="relative flex h-5 w-full items-center">
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-(--hairline)">
              <div
                className="h-full rounded-full bg-(--primary) transition-[width] duration-150"
                style={{ width: `${total > 1 ? ((clamped - 1) / (total - 1)) * 100 : 100}%` }}
              />
              {frames.map((frame) => {
                if (!frame.hasToolError && !frame.hadDispatch) return null;
                const leftPct = total > 1 ? ((frame.step - 1) / (total - 1)) * 100 : 0;
                return (
                  <span
                    key={frame.step}
                    aria-hidden
                    className={`pointer-events-none absolute top-0 h-full w-1 -translate-x-1/2 ${
                      frame.hasToolError ? "bg-(--err)" : "bg-(--warn)"
                    }`}
                    style={{ left: `${leftPct}%` }}
                  />
                );
              })}
            </div>
            <input
              type="range"
              min={1}
              max={Math.max(1, total)}
              value={clamped}
              aria-label={t("Replay timeline steps")}
              onChange={(e) => {
                onPlayingChange(false);
                onStepChange(Number(e.target.value));
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>

          {/* Transport controls + Rewind-and-Correct CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => {
                  onPlayingChange(false);
                  onStepChange(1);
                }}
                disabled={clamped <= 1}
                title={t("Restart from step 1")}
                aria-label={t("Restart from step 1")}
              >
                <RotateCcw className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => {
                  onPlayingChange(false);
                  onStepChange(Math.max(1, clamped - 1));
                }}
                disabled={clamped <= 1}
                title={t("Previous step")}
                aria-label={t("Previous step")}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (clamped >= total && !playing) {
                    onStepChange(1, { stream: true });
                    onPlayingChange(true);
                  } else {
                    onPlayingChange(!playing);
                  }
                }}
                className="min-w-20"
              >
                {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                <span>{playing ? t("Pause") : clamped >= total ? t("Replay") : t("Play")}</span>
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => {
                  onPlayingChange(false);
                  onStepChange(Math.min(total, clamped + 1));
                }}
                disabled={clamped >= total}
                title={t("Next step")}
                aria-label={t("Next step")}
              >
                <ChevronRight className="size-4" />
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={cycleSpeed}
                className="ml-1 font-mono"
                title={t("Playback speed")}
              >
                {speed}x
              </Button>
            </div>

            {rewindTarget && (
              <Button type="button" size="sm" variant="outline" onClick={openRewind}>
                <GitFork className="size-3.5 text-(--primary)" />
                <span>{t("Rewind & correct here")}</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Rewind & Clean Fork Replay Dialog (with optional Tool Result override) */}
      <Dialog open={rewindOpen} onOpenChange={setRewindOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GitFork className="size-4 text-(--primary)" />
              {t("Rewind & correct from step {step}", { step: clamped })}
            </DialogTitle>
            <DialogDescription>
              {rewindTarget
                ? t(
                    "Forks a clean conversation keeping the first {kept} step(s) and dropping {dropped} later step(s) from model context. The original conversation stays untouched.",
                    { kept: rewindTarget.keptSteps, dropped: rewindTarget.droppedSteps },
                  )
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[65vh] space-y-3 overflow-y-auto py-2 pr-1">
            {rewindTarget?.hadDispatchAfter && (
              <div className="flex items-start gap-2 rounded-[10px] border border-(--warn)/35 bg-(--warn)/10 p-3 text-xs text-(--warn)">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <p>
                  {t(
                    "Later steps dispatched worker(s). The forked branch gets a clean LLM context and fresh dispatch state, but external actions already committed by earlier workers are not auto-reverted.",
                  )}
                </p>
              </div>
            )}

            {editableTools.length > 0 && (
              <div className="space-y-2 rounded-[12px] border border-(--hairline) bg-(--canvas-soft)/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="flex items-center gap-1.5 text-xs">
                    <Wrench className="size-3.5 text-(--primary)" />
                    {t("Override tool result(s) in forked branch (optional)")}
                  </Label>
                  <div className="flex items-center gap-1.5">
                    {errorToolCount > 0 && editableTools.length > errorToolCount && (
                      <Button
                        type="button"
                        size="xs"
                        variant={onlyErrorTools ? "default" : "outline"}
                        onClick={() => setOnlyErrorTools((prev) => !prev)}
                      >
                        {t("Errors only ({count})", { count: errorToolCount })}
                      </Button>
                    )}
                    {editedToolCount > 0 && (
                      <span className="rounded-full border border-(--primary)/35 bg-(--primary)/10 px-2 py-0.5 font-mono text-[10px] text-(--primary)">
                        {t("{count} edited", { count: editedToolCount })}
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-(--mute)">
                  {t(
                    "Original tool logs remain untouched. Only the forked replay branch receives your edited tool output.",
                  )}
                </p>

                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {visibleTools.map((tr) => {
                    const expanded = expandedToolKey === tr.key;
                    const ov = toolOverrides[tr.key];
                    const currentContent = ov ? ov.content : tr.content;
                    const currentIsError = ov ? ov.isError : tr.isError;
                    return (
                      <div
                        key={tr.key}
                        className="rounded-[10px] border border-(--hairline) bg-(--panel)"
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setExpandedToolKey(expanded ? null : tr.key)}
                          className="h-auto w-full justify-between px-3 py-2 text-left"
                        >
                          <span className="flex min-w-0 items-center gap-2 font-mono text-[11px]">
                            {expanded ? (
                              <ChevronDown className="size-3.5 shrink-0 text-(--mute)" />
                            ) : (
                              <ChevronRight className="size-3.5 shrink-0 text-(--mute)" />
                            )}
                            <span className="text-(--faint)">#{tr.step}</span>
                            <span className="truncate font-medium text-(--ink-strong)">
                              {tr.toolName}
                            </span>
                            {tr.isError && !ov && (
                              <span className="rounded bg-(--err)/15 px-1.5 py-0.5 text-[10px] text-(--err)">
                                {t("Error")}
                              </span>
                            )}
                            {ov && (
                              <span className="rounded bg-(--ok)/15 px-1.5 py-0.5 text-[10px] text-(--ok)">
                                {t("Edited")}
                              </span>
                            )}
                          </span>
                          <span className="max-w-44 truncate font-mono text-[10px] text-(--mute)">
                            {currentContent.slice(0, 48)}
                          </span>
                        </Button>

                        {expanded && (
                          <div className="space-y-2 border-t border-(--hairline) p-3">
                            <Textarea
                              rows={4}
                              className="font-mono text-xs"
                              value={currentContent}
                              onChange={(e) => updateToolOverride(tr, { content: e.target.value })}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Button
                                type="button"
                                size="xs"
                                variant={!currentIsError ? "default" : "outline"}
                                onClick={() => updateToolOverride(tr, { isError: !currentIsError })}
                              >
                                {!currentIsError && <Check className="size-3" />}
                                {t("Mark as successful tool result")}
                              </Button>
                              {ov && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => resetToolOverride(tr.key)}
                                >
                                  <RotateCcw className="size-3" />
                                  {t("Reset")}
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-[12px] border border-(--hairline) bg-(--canvas-soft)/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-auto px-1 py-0.5 text-xs font-medium text-(--ink-strong)"
                  onClick={() => setKnobsOpen((prev) => !prev)}
                >
                  {knobsOpen ? (
                    <ChevronDown className="size-3.5 text-(--mute)" />
                  ) : (
                    <ChevronRight className="size-3.5 text-(--mute)" />
                  )}
                  <SlidersHorizontal className="size-3.5 text-(--primary)" />
                  {t("Replay with tuned knobs (model / effort / prompt patch, optional)")}
                </Button>
                {hasKnobOverride && (
                  <span className="rounded-full border border-(--primary)/35 bg-(--primary)/10 px-2 py-0.5 font-mono text-[10px] text-(--primary)">
                    {t("Knobs tuned")}
                  </span>
                )}
              </div>
              {knobsOpen && (
                <div className="mt-3 space-y-2.5 border-t border-(--hairline)/70 pt-3">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-(--mute)">{t("Override model")}</Label>
                      <Select
                        value={knobModel}
                        onValueChange={(v) => setKnobModel(v ?? "__default__")}
                      >
                        <SelectTrigger size="sm" className="w-full text-xs">
                          <SelectValue
                            render={(v) =>
                              v === "__default__" ? t("Keep member default model") : String(v)
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__default__">
                            {t("Keep member default model")}
                          </SelectItem>
                          {availableModels.map((m) => (
                            <SelectItem key={m} value={m}>
                              {m}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-(--mute)">{t("Reasoning effort")}</Label>
                      <Select
                        value={knobEffort}
                        onValueChange={(v) => setKnobEffort(v ?? "__default__")}
                      >
                        <SelectTrigger size="sm" className="w-full text-xs">
                          <SelectValue
                            render={(v) =>
                              v === "__default__" ? t("Keep default effort") : String(v)
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__default__">{t("Keep default effort")}</SelectItem>
                          <SelectItem value="none">{t("none (fastest)")}</SelectItem>
                          <SelectItem value="low">low</SelectItem>
                          <SelectItem value="high">high</SelectItem>
                          <SelectItem value="max">max</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-(--mute)">
                      {t(
                        "Prompt patch (appended only to this replay's SOUL.md; live member unchanged)",
                      )}
                    </Label>
                    <Textarea
                      rows={2}
                      className="text-xs"
                      value={knobPromptPatch}
                      onChange={(e) => setKnobPromptPatch(e.target.value)}
                      placeholder={t(
                        "e.g. Dispatch repository investigations to coder immediately instead of guessing.",
                      )}
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <Label>
                {rewindTarget?.isUserMessage
                  ? t("Edited instruction (replaces step {step})", { step: clamped })
                  : editedToolCount > 0
                    ? t("Continuation instruction (optional when tool result is edited)")
                    : t("Correction instruction (continues cleanly after step {step})", {
                        step: clamped,
                      })}
              </Label>
              <Textarea
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  editedToolCount > 0
                    ? t("Continue based on the corrected tool output above.")
                    : t("Clarify what PA should do from this point…")
                }
                autoFocus={editableTools.length === 0}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRewindOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button disabled={!canSubmit || replayMut.isPending} onClick={handleConfirmRewind}>
              <GitFork className="size-3.5" />
              {replayMut.isPending ? t("Replaying…") : t("Fork & run replay")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
