"use client";

import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, FlaskConical, Loader2, Sparkles, ThumbsDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api, type SynthesizedEvalCaseResponse } from "@/lib/api";

interface ChatFeedbackDialogProps {
  runId: string;
  /** Optional positive reference run from a satisfactory Rewind & Replay fork. */
  goodRunId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRecorded?: () => void;
}

/** P0 AI-native in-chat feedback → regression case flywheel:
 *  Zero form clutter — user writes 1 sentence (or leaves blank), AI synthesizes
 *  an EvalCase with `llm_judge` rubric & routing assertions, 1 click saves it. */
export function ChatFeedbackDialog({
  runId,
  goodRunId,
  open,
  onOpenChange,
  onRecorded,
}: ChatFeedbackDialogProps) {
  const [feedback, setFeedback] = useState("");
  const [draft, setDraft] = useState<SynthesizedEvalCaseResponse | null>(null);
  const [savedSuiteId, setSavedSuiteId] = useState<string | null>(null);

  const feedbackOnlyMutation = useMutation({
    mutationFn: () =>
      api.saveRunFeedback({
        runId,
        rating: "down",
        tags: ["chat-feedback"],
        note: feedback.trim() || null,
      }),
    onSuccess: () => {
      toast.success("已记录差评反馈");
      onRecorded?.();
      onOpenChange(false);
      setFeedback("");
      setDraft(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "提交反馈失败"),
  });

  const synthesizeMutation = useMutation({
    mutationFn: () =>
      api.synthesizeEvalCase({
        runId,
        ...(goodRunId ? { goodRunId } : {}),
        feedback: feedback.trim() || undefined,
        useAi: true,
      }),
    onSuccess: (data) => setDraft(data),
    onError: (err) => toast.error(err instanceof Error ? err.message : "AI 生成用例失败"),
  });

  const promoteMutation = useMutation({
    mutationFn: (d: SynthesizedEvalCaseResponse) =>
      api.promoteRunToEval({
        runId,
        suiteId: d.suiteId,
        suiteName: d.suiteName,
        caseId: d.case.id,
        caseName: d.case.name,
        tags: d.case.tags,
        note: feedback.trim() || d.rationale,
        input: d.case.input,
        graders: d.case.graders as unknown as Array<Record<string, unknown>>,
        targetAgentId: d.targetRef,
      }),
    onSuccess: (res) => {
      setSavedSuiteId(res.suite.id);
      toast.success(`已加入回归集 ${res.suite.name}`);
      onRecorded?.();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存回归用例失败"),
  });

  function handleClose(nextOpen: boolean) {
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setDraft(null);
      setSavedSuiteId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            <ThumbsDown className="size-4 text-(--err)" />
            {goodRunId ? "对比原分支与重跑结果 → 沉淀回归用例" : "纠偏并沉淀为回归用例"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {goodRunId
              ? "AI 会同时对比原分支（负样本）与本次重跑（正样本）的真实回答差异，自动提炼更精准的语义评判 Rubric。"
              : "用一句话说明这一轮哪里不好，AI 会自动提炼出可复现的回归用例和评分标准，后续改配置或自动调优时都会回归校验。"}
          </DialogDescription>
        </DialogHeader>

        {savedSuiteId ? (
          <div className="space-y-3 rounded-xl border border-(--ok)/35 bg-(--ok)/10 p-3.5 text-xs">
            <div className="flex items-center gap-2 font-medium text-(--ok)">
              <CheckCircle2 className="size-4 shrink-0" />
              已沉淀到回归评估集（{savedSuiteId}）
            </div>
            <p className="text-(--mute)">
              这条真实对话已变成永久回归题。以后给成员调模型、改 SOUL.md 或跑 Auto-Tune
              时都会自动验证不再复发。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <Link
                href={`/system/evals?suite=${encodeURIComponent(savedSuiteId)}`}
                className={buttonVariants({ size: "sm", variant: "default" })}
              >
                <FlaskConical className="size-3.5" />
                查看评估集
              </Link>
              <Button size="sm" variant="ghost" onClick={() => handleClose(false)}>
                回到对话
              </Button>
            </div>
          </div>
        ) : !draft ? (
          <div className="space-y-3">
            <Textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="例如：这题应该直接派给 coder，不要自己空谈；或：回答太啰嗦，没有给出具体文件路径（可留空）"
              className="min-h-20 text-xs"
              autoFocus
            />
            <DialogFooter className="flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={feedbackOnlyMutation.isPending || synthesizeMutation.isPending}
                onClick={() => feedbackOnlyMutation.mutate()}
              >
                {feedbackOnlyMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
                仅记差评
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={synthesizeMutation.isPending || feedbackOnlyMutation.isPending}
                onClick={() => synthesizeMutation.mutate()}
              >
                {synthesizeMutation.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                {synthesizeMutation.isPending ? "AI 正在提炼用例…" : "AI 生成回归用例"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2 rounded-xl border border-(--primary)/30 bg-(--canvas-soft) p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-(--ink-strong)">{draft.case.name}</span>
                <span className="rounded-full border border-(--hairline) bg-(--panel) px-2 py-0.5 font-mono text-[10px] text-(--mute)">
                  {draft.suiteId} · {draft.source === "ai" ? "AI 提炼" : "规则提炼"}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-(--mute)">{draft.rationale}</p>
              <div className="rounded-lg border border-(--hairline)/80 bg-(--panel) p-2.5">
                <div className="font-mono text-[10px] uppercase text-(--faint)">原问题输入</div>
                <p className="mt-1 line-clamp-3 text-[11px] text-(--ink)">
                  {typeof draft.case.input === "string"
                    ? draft.case.input
                    : JSON.stringify(draft.case.input)}
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-mono text-[10px] uppercase text-(--faint)">
                  自动生成的判定条件（{draft.case.graders.length} 项）
                </div>
                {draft.case.graders.map((g, idx) => (
                  <div
                    key={idx}
                    className="rounded-md border border-(--hairline)/70 bg-(--panel) px-2.5 py-1.5 text-[11px] text-(--ink)"
                  >
                    <span className="mr-1.5 font-mono text-[10px] text-(--primary)">{g.type}</span>
                    {"rubric" in g && typeof g.rubric === "string"
                      ? g.rubric
                      : "toolName" in g && typeof g.toolName === "string"
                        ? g.toolName
                        : JSON.stringify(g)}
                  </div>
                ))}
              </div>
            </div>
            <DialogFooter className="flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={promoteMutation.isPending}
                onClick={() => setDraft(null)}
              >
                返回修改描述
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={promoteMutation.isPending}
                onClick={() => promoteMutation.mutate(draft)}
              >
                {promoteMutation.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="size-3.5" />
                )}
                确认加入回归集
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
