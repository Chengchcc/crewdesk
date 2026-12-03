import { describe, expect, test } from "bun:test";
import { classifyJsonFields, parseStructuredMessage } from "./workflow-json-message";

describe("parseStructuredMessage", () => {
  test("parses workflow node Input prompt with instructions, Input JSON, and output schema", () => {
    const prompt = [
      "You are the chapter brief planner. Produce a structured brief.",
      "",
      'Input: {"chapterId":"vol3-ch11","chapterGoal":"Chapter 11: Scale on the plateau (with braces {example})","attempt":2}',
      "",
      'Respond with ONLY a valid JSON object matching this schema: {"type":"object","properties":{"briefPath":{"type":"string"}}}',
    ].join("\n");

    const parsed = parseStructuredMessage(prompt, "user");
    expect(parsed?.kind).toBe("workflow_input");
    if (parsed?.kind === "workflow_input") {
      expect(parsed.instructions).toContain("chapter brief planner");
      expect(parsed.input).toEqual({
        chapterId: "vol3-ch11",
        chapterGoal: "Chapter 11: Scale on the plateau (with braces {example})",
        attempt: 2,
      });
      expect(parsed.outputSchema).toMatchObject({ type: "object" });
      expect(parsed.retryNote).toBeUndefined();
    }
  });

  test("parses assistant bare JSON output and fenced JSON output", () => {
    const bare =
      '{"briefPath":"outline/vol3-ch11-chapter-brief.md","verdict":"PASS","summary":"Produced chapter brief"}';
    const p1 = parseStructuredMessage(bare, "assistant");
    expect(p1?.kind).toBe("json_output");
    if (p1?.kind === "json_output") {
      expect(p1.data.verdict).toBe("PASS");
      expect(p1.data.briefPath).toBe("outline/vol3-ch11-chapter-brief.md");
    }

    const fenced = '```json\n{"status":"revise","issues":["pacing","dialogue"]}\n```';
    const p2 = parseStructuredMessage(fenced, "assistant");
    expect(p2?.kind).toBe("json_output");
    if (p2?.kind === "json_output") {
      expect(p2.data.issues).toEqual(["pacing", "dialogue"]);
    }
  });

  test("ignores normal prose and invalid JSON", () => {
    expect(parseStructuredMessage("This is ordinary prose, not JSON.", "assistant")).toBeNull();
    expect(parseStructuredMessage("hello world", "user")).toBeNull();
    expect(parseStructuredMessage("{not valid json}", "assistant")).toBeNull();
    expect(parseStructuredMessage("[1, 2, 3]", "assistant")).toBeNull();
  });

  test("classifyJsonFields buckets verdict, paths, scalars, narratives, and complex values", () => {
    const c = classifyJsonFields({
      verdict: "PASS",
      briefPath: "outline/vol3-ch11-chapter-brief.md",
      chapterId: "vol3-ch11",
      wordCount: 4200,
      summary: "Produced complete chapter brief with motif axis locked.",
      rework: { from: "review", reason: "tighten opening" },
    });
    expect(c.verdict).toEqual({ key: "verdict", value: "PASS", tone: "ok" });
    expect(c.paths).toEqual([{ key: "briefPath", value: "outline/vol3-ch11-chapter-brief.md" }]);
    expect(c.scalars).toEqual([
      { key: "chapterId", value: "vol3-ch11" },
      { key: "wordCount", value: "4200" },
    ]);
    expect(c.narratives).toEqual([
      { key: "summary", value: "Produced complete chapter brief with motif axis locked." },
    ]);
    expect(c.complex).toEqual([
      { key: "rework", value: { from: "review", reason: "tighten opening" } },
    ]);
  });
});
