import { describe, expect, test } from "bun:test";
import { extractClipboardImages, extractHtmlDataImage, normalizeImageMime } from "./composer-media";
import {
  applyReferenceInsertion,
  filterReferences,
  type ReferenceItem,
} from "./composer-references";

describe("composer-media", () => {
  test("normalizes common image mime aliases", () => {
    expect(normalizeImageMime("image/jpg")).toBe("image/jpeg");
    expect(normalizeImageMime("IMAGE/X-PNG")).toBe("image/png");
    expect(normalizeImageMime("image/webp")).toBe("image/webp");
  });

  test("extracts inline data:image from copied HTML img tags", () => {
    const img = extractHtmlDataImage(
      '<div><img alt="snap" src="data:image/png;base64,iVBORw0KGgo=" /></div>',
    );
    expect(img).toEqual({
      type: "image",
      mediaType: "image/png",
      base64: "iVBORw0KGgo=",
    });
    expect(extractHtmlDataImage('<img src="https://example.com/a.png" />')).toBeNull();
  });

  test("extractClipboardImages deduplicates items/files and ignores non-images", () => {
    const png = new File(["abc"], "shot.png", { type: "image/png" });
    const txt = new File(["hi"], "notes.txt", { type: "text/plain" });
    const res = extractClipboardImages({
      items: [
        { kind: "file", type: "image/png", getAsFile: () => png },
        { kind: "file", type: "text/plain", getAsFile: () => txt },
      ],
      files: [png, txt],
      getData: () => "",
    });
    expect(res.files).toHaveLength(1);
    expect(res.files[0]?.name).toBe("shot.png");
    expect(res.inlineImages).toHaveLength(0);
  });

  test("extractClipboardImages falls back to HTML data:image when no file and no plain text", () => {
    const res = extractClipboardImages({
      items: [],
      files: [],
      getData: (fmt) =>
        fmt === "text/html" ? '<img src="data:image/jpeg;base64,/9j/4AAQ" />' : "",
    });
    expect(res.files).toHaveLength(0);
    expect(res.inlineImages).toEqual([
      { type: "image", mediaType: "image/jpeg", base64: "/9j/4AAQ" },
    ]);
  });

  test("extractClipboardImages does not steal normal text+html clipboard paste", () => {
    const res = extractClipboardImages({
      items: [],
      files: [],
      getData: (fmt) =>
        fmt === "text/plain"
          ? "Hello world"
          : '<p>Hello <img src="data:image/png;base64,AAAA" /></p>',
    });
    expect(res.files).toHaveLength(0);
    expect(res.inlineImages).toHaveLength(0);
  });
});

describe("composer-references", () => {
  const sample: ReferenceItem[] = [
    {
      kind: "artifact",
      value: "artifacts://reports/q1.md",
      label: "q1.md",
      detail: "reports",
    },
    {
      kind: "wiki",
      value: "wiki://decisions/auth.md",
      label: "Auth decision",
      detail: "decisions/auth.md",
    },
    {
      kind: "workflow",
      value: "workflow://artifact-gc",
      label: "Weekly artifact GC",
      detail: "artifact-gc",
    },
    {
      kind: "project",
      value: "project://proj-1",
      label: "My Agent Team",
      detail: "https://github.com/org/repo",
    },
  ];

  test("filters by category and substring across value, label, and detail", () => {
    expect(filterReferences(sample, "", "artifact")).toHaveLength(1);
    expect(filterReferences(sample, "gc", "all").map((r) => r.value)).toEqual([
      "workflow://artifact-gc",
    ]);
    expect(filterReferences(sample, "github.com", "all").map((r) => r.value)).toEqual([
      "project://proj-1",
    ]);
    expect(filterReferences(sample, "wiki", "all").map((r) => r.value)).toEqual([
      "wiki://decisions/auth.md",
    ]);
  });

  test("applyReferenceInsertion replaces @query before cursor", () => {
    const res = applyReferenceInsertion(
      "please check @q1 and summarize",
      16,
      "artifacts://reports/q1.md",
      true,
    );
    expect(res.nextText).toBe("please check artifacts://reports/q1.md  and summarize");
    expect(res.nextCursor).toBe("please check artifacts://reports/q1.md ".length);
  });

  test("applyReferenceInsertion inserts at cursor with leading space when opened via button", () => {
    const atEnd = applyReferenceInsertion("check", 5, "artifacts://reports/q1.md", false);
    expect(atEnd.nextText).toBe("check artifacts://reports/q1.md ");
    expect(atEnd.nextCursor).toBe(atEnd.nextText.length);

    const onEmpty = applyReferenceInsertion("", 0, "wiki://decisions/auth.md", false);
    expect(onEmpty.nextText).toBe("wiki://decisions/auth.md ");
  });
});
