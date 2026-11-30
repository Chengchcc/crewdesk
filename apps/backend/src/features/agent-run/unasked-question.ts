/** ADR 0066 / the product walk (2026-11-18): a run can end with its answer
 *  asking the human something while NEVER opening an ask. The question is then
 *  invisible to the attention inbox, and nothing notices.
 *
 *  This is an OBSERVATION, not a gate: it records a fact so the real hit rate
 *  can be measured before anything is surfaced. A text heuristic will have
 *  false positives (code snippets, rhetorical questions, quoted material), and
 *  putting those into the inbox would train people to ignore the inbox. */

/** The last paragraph of an answer — where a closing question lives. */
export function lastParagraph(text: string): string {
  const parts = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  return parts.at(-1) ?? "";
}

/** Polite open-ended closing offers / greetings that invite further chat rather
 *  than blocking on a concrete pending decision. */
const POLITE_CLOSING_RE =
  /(?:有什么(?:我可以|能)?帮|还有什么(?:我可以|能)?帮|需要我(?:再具体|展开|进一步|多说)|你(?:现在)?想做什么|想(?:从哪|了解哪|先看哪|聊点什么)|我们慢慢聊|how can i help|anything else i can help|what would you like to (?:do|explore|work on))/i;

/** Does the closing paragraph ask the human something?
 *
 *  Deliberately narrow: a question mark in the LAST paragraph. A question mark
 *  anywhere is mostly code, tables and quotes; a question mark at the end is
 *  how a person hands a decision back. Polite open-ended sign-offs are ignored
 *  so greetings and pure explanations do not drown real unasked decisions. */
export function endsWithQuestion(text: string): boolean {
  const tail = lastParagraph(text);
  if (tail === "") return false;
  // Ignore fenced code: a `?` inside a snippet is not a question to the human.
  const withoutCode = tail.replace(/```[\s\S]*?```/g, "").trim();
  if (!/[?？]/.test(withoutCode)) return false;
  if (POLITE_CLOSING_RE.test(withoutCode)) return false;
  return true;
}
