"use client";

import { Check, HelpCircle, XCircle } from "lucide-react";
import type { SettledAskRecord } from "@/lib/conversation-reducer";
import { t } from "@/lib/i18n";

interface AskQuestionItem {
  readonly id: string;
  readonly question: string;
  readonly options: ReadonlyMap<string, string>;
}

export interface AskAnswerRow {
  readonly id: string;
  readonly question: string;
  readonly answers: readonly string[];
  readonly skipped: boolean;
}

function parseQuestions(raw: readonly unknown[]): AskQuestionItem[] {
  const out: AskQuestionItem[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as { id?: unknown; question?: unknown; options?: unknown };
    const id = typeof rec.id === "string" ? rec.id : "";
    const question = typeof rec.question === "string" ? rec.question : "";
    if (!id && !question) continue;
    const options = new Map<string, string>();
    if (Array.isArray(rec.options)) {
      for (const opt of rec.options) {
        if (typeof opt !== "object" || opt === null) continue;
        const o = opt as { value?: unknown; label?: unknown };
        if (typeof o.value === "string") {
          options.set(o.value, typeof o.label === "string" && o.label ? o.label : o.value);
        }
      }
    }
    out.push({ id, question, options });
  }
  return out;
}

function decodeAnswerEntry(
  entry: unknown,
  options?: ReadonlyMap<string, string>,
): { answers: string[]; skipped: boolean } {
  if (typeof entry !== "object" || entry === null) return { answers: [], skipped: false };
  const rec = entry as { state?: unknown; value?: unknown };
  if (rec.state === "skipped") return { answers: [], skipped: true };
  const chosen = rec.value;
  if (typeof chosen !== "object" || chosen === null) return { answers: [], skipped: false };
  const c = chosen as { kind?: unknown; value?: unknown; freeformValues?: unknown };
  const labelOf = (v: string) => options?.get(v) ?? v;
  const answers: string[] = [];
  if (c.kind === "selected-many" && Array.isArray(c.value)) {
    for (const v of c.value) {
      if (typeof v === "string" && v !== "") answers.push(labelOf(v));
    }
  } else if (c.kind === "selected" && typeof c.value === "string" && c.value !== "") {
    answers.push(labelOf(c.value));
  } else if (c.kind === "text" && typeof c.value === "string" && c.value !== "") {
    answers.push(c.value);
  }
  if (Array.isArray(c.freeformValues)) {
    for (const v of c.freeformValues) {
      if (typeof v === "string" && v !== "") answers.push(v);
    }
  }
  return { answers, skipped: false };
}

/** Pair the durable questions (including option labels) with the protocol's
 *  `answers` map so settled Q&A rows show human-readable labels rather than
 *  opaque option values like `hold` or `0 3 * * 0`. */
export function resolveAskAnswerRows(ask: SettledAskRecord): AskAnswerRow[] {
  const questions = parseQuestions(ask.questions);
  const answerMap =
    typeof ask.answer === "object" && ask.answer !== null
      ? (ask.answer as Record<string, unknown>)
      : {};
  const seen = new Set<string>();
  const rows: AskAnswerRow[] = [];

  for (const q of questions) {
    if (q.id) seen.add(q.id);
    const decoded = q.id
      ? decodeAnswerEntry(answerMap[q.id], q.options)
      : { answers: [], skipped: false };
    rows.push({
      id: q.id || q.question,
      question: q.question || q.id,
      answers: decoded.answers,
      skipped: decoded.skipped,
    });
  }

  for (const [id, entry] of Object.entries(answerMap)) {
    if (seen.has(id)) continue;
    const decoded = decodeAnswerEntry(entry);
    if (decoded.answers.length === 0 && !decoded.skipped) continue;
    rows.push({
      id,
      question: id,
      answers: decoded.answers,
      skipped: decoded.skipped,
    });
  }
  return rows;
}

/** Settled HITL Q&A record: renders the question(s) the agent asked together
 *  with the human's submitted answer(s) so a conversation stays coherent
 *  across live completion and page reloads. */
export function SettledAskCard({ ask }: { ask: SettledAskRecord }) {
  const rows = resolveAskAnswerRows(ask);
  const declined = ask.response === "decline";
  const cancelled = ask.response === "cancel";
  const headerLabel = cancelled
    ? t("Question cancelled")
    : declined
      ? t("Question declined")
      : t("Answered");

  return (
    <div
      data-testid="ask-answered"
      className="my-3 rounded-xl border border-(--hairline) bg-(--panel)/70 px-3.5 py-2.5"
    >
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-(--mute)">
        {declined || cancelled ? (
          <XCircle className="size-3.5 shrink-0 text-(--warn)" aria-hidden />
        ) : (
          <HelpCircle className="size-3.5 shrink-0 text-(--primary-deep)" aria-hidden />
        )}
        <span>{headerLabel}</span>
      </div>
      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.id} className="space-y-1">
              <p className="text-xs leading-relaxed text-(--mute)">{row.question}</p>
              {row.answers.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {row.answers.map((ans, idx) => (
                    <span
                      key={`${row.id}:${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-(--primary)/25 bg-(--primary)/8 px-2 py-0.5 text-xs font-medium text-(--ink-strong)"
                    >
                      <Check className="size-3 shrink-0 text-(--primary)" aria-hidden />
                      <span className="wrap-break-word">{ans}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs italic text-(--faint)">
                  {row.skipped
                    ? t("Skipped")
                    : declined || cancelled
                      ? headerLabel
                      : t("No answer")}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
