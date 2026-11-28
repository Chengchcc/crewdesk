import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveAskAnswerRows, SettledAskCard } from "./SettledAskCard";

describe("SettledAskCard", () => {
  test("resolves option values to their human-readable labels", () => {
    const ask = {
      callId: "c1",
      response: "accept" as const,
      questions: [
        {
          id: "path",
          kind: "select",
          question: "How should cleanup ship?",
          options: [
            { label: "Hold for now (draft only)", value: "hold" },
            { label: "Build backend endpoint", value: "workflow" },
          ],
        },
      ],
      answer: {
        path: { state: "submitted", value: { kind: "selected", value: "hold" } },
      },
    };
    expect(resolveAskAnswerRows(ask)).toEqual([
      {
        id: "path",
        question: "How should cleanup ship?",
        answers: ["Hold for now (draft only)"],
        skipped: false,
      },
    ]);
    const html = renderToStaticMarkup(<SettledAskCard ask={ask} />);
    expect(html).toContain('data-testid="ask-answered"');
    expect(html).toContain("How should cleanup ship?");
    expect(html).toContain("Hold for now (draft only)");
  });

  test("renders multi-select with freeform text and skipped answers", () => {
    const ask = {
      callId: "c2",
      response: "accept" as const,
      questions: [
        {
          id: "q1",
          question: "Pick targets",
          options: [{ label: "Web", value: "web" }],
        },
        { id: "q2", question: "Extra notes" },
      ],
      answer: {
        q1: {
          state: "submitted",
          value: { kind: "selected-many", value: ["web"], freeformValues: ["custom"] },
        },
        q2: { state: "skipped" },
      },
    };
    expect(resolveAskAnswerRows(ask)).toEqual([
      { id: "q1", question: "Pick targets", answers: ["Web", "custom"], skipped: false },
      { id: "q2", question: "Extra notes", answers: [], skipped: true },
    ]);
  });

  test("marks declined and cancelled questions distinctly", () => {
    const html = renderToStaticMarkup(
      <SettledAskCard
        ask={{
          callId: "c3",
          response: "decline",
          questions: [{ id: "q1", question: "Continue?" }],
        }}
      />,
    );
    expect(html).toContain("Question declined");
    expect(html).toContain("Continue?");
  });
});
