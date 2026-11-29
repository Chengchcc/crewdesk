import { extractResourceUris } from "@chengchenccc/api-contract";

interface MdastNode {
  type: string;
  children?: MdastNode[];
  value?: string;
  url?: string;
}

function splitResourceLinks(value: string): MdastNode[] {
  const matches = extractResourceUris(value);
  if (matches.length === 0) return [{ type: "text", value }];
  const nodes: MdastNode[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start > cursor) {
      nodes.push({ type: "text", value: value.slice(cursor, m.start) });
    }
    nodes.push({
      type: "link",
      url: m.canonical,
      children: [{ type: "text", value: m.raw }],
    });
    cursor = m.end;
  }
  if (cursor < value.length) {
    nodes.push({ type: "text", value: value.slice(cursor) });
  }
  return nodes;
}

/** Convert bare CrewDesk domain URIs (`artifacts://`, `requirement://`,
 *  `workflow://`, `wiki://`, `project://`, `chat://`, `agent://`, plus legacy
 *  `conversation:<id>:<from>-<to>`) in markdown text nodes into links so the
 *  Markdown `a` renderer turns them into semantic chips/cards. Skips code
 *  spans/fences automatically — only `text` nodes are transformed. */
export function remarkResourceUris() {
  return (tree: MdastNode) => {
    function walk(node: MdastNode) {
      if (!node.children || node.type === "link") return;
      node.children = node.children.flatMap((child) => {
        if (child.type === "text" && child.value) {
          return splitResourceLinks(child.value);
        }
        walk(child);
        return [child];
      });
    }
    walk(tree);
  };
}

/** Backward-compatible alias (superset: covers artifacts:// and all domain URIs). */
export const remarkArtifactUrls = remarkResourceUris;
