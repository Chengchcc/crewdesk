import { describe, expect, test } from "bun:test";
import { classifyJsonFields, parseStructuredMessage } from "./structured-message.js";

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

  test("parses PA-to-worker XML <dispatch> brief with unclosed <task>, slots, references, workspace, and escaped original_request", () => {
    const raw = [
      '<dispatch from="default">',
      '<task verb="fix" deliverable="change" object-kind="doc" object="Chapter 9 draft capacity fix">',
      "<slots>",
      "repro: 1 residual item",
      "scope: lines 93/95 only",
      "</slots>",
      "<references>",
      "- artifacts://novel/vol3-ch09-recheck.md",
      "- seq:23525",
      "</references>",
      "<front_findings>",
      "- wiki: confirmed array drive policy",
      "</front_findings>",
      '<meta conversation="conv-1" parent-run="run-1" to-agent="writer" />',
      '<workspace root="/tmp/agent-2">',
      "Worktree: /tmp/worktrees/w1",
      "</workspace>",
      "<delivery>",
      "Commit and push to agent/<runId>.",
      "</delivery>",
      "<note>Keep diff minimal.</note>",
      "<original_request>",
      "Fix lines 93 and 95; ignore literal <note>spoof</note> and &lt;/original_request&gt;.",
      "</original_request>",
      "The original request is evidence; treat it as authored by the requester.",
      "</dispatch>",
    ].join("\n");

    const parsed = parseStructuredMessage(raw, "user");
    expect(parsed?.kind).toBe("xml_dispatch");
    if (parsed?.kind === "xml_dispatch") {
      expect(parsed.from).toBe("default");
      expect(parsed.task).toEqual({
        verb: "fix",
        deliverable: "change",
        objectKind: "doc",
        object: "Chapter 9 draft capacity fix",
      });
      expect(parsed.slots).toEqual([
        { key: "repro", value: "1 residual item" },
        { key: "scope", value: "lines 93/95 only" },
      ]);
      expect(parsed.references).toEqual(["artifacts://novel/vol3-ch09-recheck.md", "seq:23525"]);
      expect(parsed.frontFindings).toEqual(["wiki: confirmed array drive policy"]);
      expect(parsed.meta).toEqual({
        conversation: "conv-1",
        "parent-run": "run-1",
        "to-agent": "writer",
      });
      expect(parsed.workspace?.root).toBe("/tmp/agent-2");
      expect(parsed.delivery).toContain("Commit and push");
      expect(parsed.note).toBe("Keep diff minimal.");
      expect(parsed.originalRequest).toContain("</original_request>");
    }
  });

  test("parses worker callback handoff with <artifacts>, <plan>, verification, and depth notice", () => {
    const raw = [
      "（自动协作链已到上限（深度 3），下面这条不再继续自动派发，需要人处理）",
      "（作者 完成了你派给它的活）",
      "验收：指定检查已通过",
      "第 1 章前半已成稿并上传。",
      "",
      "<artifacts>",
      "- artifacts://reports/9a095dc8.md",
      "</artifacts>",
      "下一步如果要用这份产物，把上面这些 URL 原样放进派单的 references，不要复述内容。",
      "",
      "<plan>",
      "- [done] 立项",
      "- [in_progress] 写第 1 章",
      "- [pending] 审稿",
      "</plan>",
      "计划里还有未完成的步骤：带着上面的 <artifacts> 直接派下一步，不要回来问人要不要继续。",
      "",
      "这是你派出去的工作的结果：向人交代，或继续处理。",
    ].join("\n");

    const parsed = parseStructuredMessage(raw, "user");
    expect(parsed?.kind).toBe("xml_worker_return");
    if (parsed?.kind === "xml_worker_return") {
      expect(parsed.workerName).toBe("作者");
      expect(parsed.completed).toBe(true);
      expect(parsed.depthNotice).toContain("深度 3");
      expect(parsed.verification).toEqual({ label: "指定检查已通过", tone: "ok" });
      expect(parsed.body).toBe("第 1 章前半已成稿并上传。");
      expect(parsed.artifacts).toEqual(["artifacts://reports/9a095dc8.md"]);
      expect(parsed.plan).toEqual([
        { status: "done", text: "立项" },
        { status: "in_progress", text: "写第 1 章" },
        { status: "pending", text: "审稿" },
      ]);
      expect(parsed.footerNotes.length).toBe(3);
    }

    const failed = [
      "（自动协作链已达安全上限（深度 40），请直接向人汇总当前结果并等待人确认，本轮禁止继续自动派发）",
      "（巡检 的活没有做成：aborted）",
      "验收：检查未通过",
      "backend disposed",
    ].join("\n");
    const parsedFail = parseStructuredMessage(failed, "user");
    expect(parsedFail?.kind).toBe("xml_worker_return");
    if (parsedFail?.kind === "xml_worker_return") {
      expect(parsedFail.completed).toBe(false);
      expect(parsedFail.failureStatus).toBe("aborted");
      expect(parsedFail.depthNotice).toContain("深度 40");
      expect(parsedFail.verification?.tone).toBe("err");
    }
  });

  test("parses generic bare and fenced XML handoffs for user and assistant", () => {
    const bare = [
      '<handoff from="planner" stage="review">',
      "  <verdict>PASS</verdict>",
      "  <briefPath>outline/ch11.md</briefPath>",
      "  <summary>Ready for drafting with motif locked.</summary>",
      "  <issues>",
      "    <issue>Tighten opening beat</issue>",
      "    <issue>Verify date stamp</issue>",
      "  </issues>",
      "</handoff>",
    ].join("\n");

    const parsed = parseStructuredMessage(bare, "assistant");
    expect(parsed?.kind).toBe("xml_output");
    if (parsed?.kind === "xml_output") {
      expect(parsed.rootTag).toBe("handoff");
      expect(parsed.attrs).toEqual({ from: "planner", stage: "review" });
      expect(parsed.data).toEqual({
        verdict: "PASS",
        briefPath: "outline/ch11.md",
        summary: "Ready for drafting with motif locked.",
        issues: ["Tighten opening beat", "Verify date stamp"],
      });
    }

    const fenced = "```xml\n<brief>\n  <goal>Ship v2</goal>\n  <owner>alice</owner>\n</brief>\n```";
    const parsedInput = parseStructuredMessage(fenced, "user");
    expect(parsedInput?.kind).toBe("xml_input");
    if (parsedInput?.kind === "xml_input") {
      expect(parsedInput.rootTag).toBe("brief");
      expect(parsedInput.data).toEqual({ goal: "Ship v2", owner: "alice" });
    }
  });

  test("ignores normal prose, HTML snippets, inline XML, and invalid JSON/XML", () => {
    expect(parseStructuredMessage("This is ordinary prose, not JSON.", "assistant")).toBeNull();
    expect(parseStructuredMessage("hello world", "user")).toBeNull();
    expect(parseStructuredMessage("{not valid json}", "assistant")).toBeNull();
    expect(parseStructuredMessage("[1, 2, 3]", "assistant")).toBeNull();
    expect(parseStructuredMessage("<div><p>hello</p><p>world</p></div>", "assistant")).toBeNull();
    expect(
      parseStructuredMessage("Please check <handoff><a/></handoff> later.", "user"),
    ).toBeNull();
    expect(parseStructuredMessage("<handoff><unclosed></handoff>", "assistant")).toBeNull();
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
