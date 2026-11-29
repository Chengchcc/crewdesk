import type {
  AskQuestionAnswerItem,
  AskQuestionItem,
  AskQuestionResult,
} from "@chengchenccc/message";
import type { EvalMockAnswer } from "./domain.js";

export interface EvalMockAskSession {
  readonly mockAnswers: readonly EvalMockAnswer[];
  round: number;
}

/** Resolve an eval trial's `ask_question` call against `fixture.mockAnswers`.
 *  Returns `null` when no scripted answer applies or rounds are exhausted so
 *  the sandbox falls back to single-turn interception instead of looping. */
export function resolveEvalMockAsk(
  session: EvalMockAskSession,
  questions: readonly AskQuestionItem[],
): AskQuestionResult | null {
  if (session.mockAnswers.length === 0 || questions.length === 0) return null;

  const matchers = session.mockAnswers.filter(
    (entry): entry is Exclude<EvalMockAnswer, string> =>
      typeof entry !== "string" && (Boolean(entry.questionId) || Boolean(entry.match)),
  );
  const sequential = session.mockAnswers.filter(
    (entry) => typeof entry === "string" || (!entry.questionId && !entry.match),
  );

  const maxRounds = sequential.length > 0 ? sequential.length : Math.min(matchers.length, 3);
  if (session.round >= maxRounds) return null;

  const seqEntry = sequential[session.round];
  const answers: AskQuestionAnswerItem[] = [];
  let matchedAny = false;

  for (const q of questions) {
    const qHaystack = `${q.header ?? ""} ${q.question}`.toLowerCase();
    const byId = matchers.find((m) => m.questionId === q.id);
    const byKeyword = !byId
      ? matchers.find((m) => m.match && qHaystack.includes(m.match.toLowerCase()))
      : undefined;
    const chosen = byId ?? byKeyword ?? seqEntry;
    if (!chosen) continue;

    matchedAny = true;
    const answerText = typeof chosen === "string" ? chosen : chosen.answer;
    const explicitSelected = typeof chosen === "string" ? undefined : chosen.selectedValues;

    if (q.kind === "select" && q.options && q.options.length > 0) {
      if (explicitSelected && explicitSelected.length > 0) {
        answers.push({ id: q.id, selectedValues: [...explicitSelected], freeText: answerText });
      } else {
        const lower = answerText.toLowerCase();
        const hit = q.options.find(
          (opt) =>
            lower.includes(opt.value.toLowerCase()) || lower.includes(opt.label.toLowerCase()),
        );
        answers.push({
          id: q.id,
          selectedValues: hit ? [hit.value] : [],
          freeText: answerText,
        });
      }
    } else {
      answers.push({
        id: q.id,
        selectedValues: [],
        freeText: answerText,
      });
    }
  }

  if (!matchedAny) return null;
  session.round += 1;
  return { answers };
}
