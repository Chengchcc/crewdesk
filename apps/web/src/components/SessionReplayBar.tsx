"use client";

import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  GitFork,
  Link2,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { useReplayFromMessage } from "@/features/conversations/hooks";
import { type ReplayFrame, resolveRewindTarget } from "@/features/conversations/replay-steps";
import { t } from "@/lib/i18n";

const SPEEDS = [0.5, 1, 2, 4] as const;

function frameRoleLabel(frame: ReplayFrame): string {
  if (frame.kind === "human") return t("You");
  if (frame.kind === "ask") return t("Question card");
  if (frame.kind === "notice") return t("Notice");
  return frame.hadDispatch ? t("Agent · dispatched") : t("Agent");
}

export function SessionReplayBar({
  conversationId,
  frames,
  step,
  playing,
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
  speed: number;
  onStepChange: (nextStep: number) => void;
  onPlayingChange: (nextPlaying: boolean) => void;
  onSpeedChange: (nextSpeed: number) => void;
  onExit: () => void;
}) {
  const router = useRouter();
  const replayMut = useReplayFromMessage();
  const [rewindOpen, setRewindOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  const total = frames.length;
  const clamped = Math.min(total, Math.max(1, step));
  const currentFrame = frames[clamped - 1] ?? null;
  const rewindTarget = resolveRewindTarget(frames, clamped);

  // Auto-advance timer when playing
  useEffect(() => {
    if (!playing || !currentFrame) return;
    if (clamped >= total) {
      onPlayingChange(false);
      return;
    }
    const delay = Math.max(300, Math.round(currentFrame.durationMs / speed));
    const timer = window.setTimeout(() => {
      onStepChange(clamped + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [playing, currentFrame, clamped, total, speed, onStepChange, onPlayingChange]);

  // Keyboard shortcuts for smooth demos (disabled while typing in rewind dialog)
  useEffect(() => {
    if (rewindOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === " ") {
        e.preventDefault();
        if (clamped >= total && !playing) {
          onStepChange(1);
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
    setRewindOpen(true);
  }

  function handleConfirmRewind() {
    if (!rewindTarget) return;
    const text = draft.trim();
    if (!text) return;
    replayMut.mutate(
      {
        id: conversationId,
        fromSeq: rewindTarget.fromSeq,
        editedContent: text,
        inclusive: rewindTarget.inclusive,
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

  return (
    <>
      <div className="mx-auto w-full max-w-[min(760px,100%)] px-4 pb-4 pt-2 sm:px-6">
        <div className="space-y-2.5 rounded-2xl border border-(--primary)/30 bg-(--panel)/95 p-3.5 shadow-lg backdrop-blur">
          {/* Step caption + progress counter */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-(--primary)/30 bg-(--primary)/10 px-2 py-0.5 font-mono text-[10px] text-(--primary)">
                {t("Replay mode")} · {clamped}/{total}
              </span>
              {currentFrame && (
                <span className="truncate text-[11px] text-(--mute)">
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

          {/* Clickable step rail */}
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label={t("Replay timeline steps")}
          >
            {frames.map((frame) => {
              const active = frame.step === clamped;
              const passed = frame.step <= clamped;
              return (
                <Button
                  key={frame.step}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    onPlayingChange(false);
                    onStepChange(frame.step);
                  }}
                  title={`#${frame.step} · ${frameRoleLabel(frame)}: ${frame.preview}`}
                  aria-label={`#${frame.step}`}
                  className="h-3 min-w-0 flex-1 rounded-full p-0 hover:bg-transparent"
                >
                  <span
                    className={`block h-1.5 w-full rounded-full transition-colors ${
                      active
                        ? "bg-(--primary)"
                        : passed
                          ? frame.hadDispatch
                            ? "bg-(--warn)/80"
                            : "bg-(--primary)/45"
                          : "bg-(--hairline)"
                    }`}
                  />
                </Button>
              );
            })}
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
                    onStepChange(1);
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

      {/* Rewind & Clean Fork Replay Dialog */}
      <Dialog open={rewindOpen} onOpenChange={setRewindOpen}>
        <DialogContent className="sm:max-w-lg">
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

          <div className="space-y-3 py-2">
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
            <div>
              <Label>
                {rewindTarget?.isUserMessage
                  ? t("Edited instruction (replaces step {step})", { step: clamped })
                  : t("Correction instruction (continues cleanly after step {step})", {
                      step: clamped,
                    })}
              </Label>
              <Textarea
                rows={4}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("Clarify what PA should do from this point…")}
                autoFocus
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRewindOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button disabled={!draft.trim() || replayMut.isPending} onClick={handleConfirmRewind}>
              <GitFork className="size-3.5" />
              {replayMut.isPending ? t("Replaying…") : t("Fork & run replay")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
