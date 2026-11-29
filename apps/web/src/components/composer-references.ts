import { api } from "@/lib/api";

export type ReferenceKind =
  | "artifact"
  | "wiki"
  | "workflow"
  | "project"
  | "requirement"
  | "conversation";

export interface ReferenceItem {
  kind: ReferenceKind;
  /** Canonical URL or product reference inserted into the composer message. */
  value: string;
  /** Human-readable display label. */
  label: string;
  /** Secondary context (folder, path, repo URL, status, etc.). */
  detail?: string;
}

export const REFERENCE_KINDS: readonly ReferenceKind[] = [
  "artifact",
  "wiki",
  "workflow",
  "project",
  "requirement",
  "conversation",
];

/** Load all citeable product resources in parallel. Individual source failures
 *  are ignored so a partial outage never blocks the rest of the picker. */
export async function loadComposerReferences(
  currentConversationId?: string,
): Promise<ReferenceItem[]> {
  const [artifactsRes, wikiRes, workflowsRes, projectsRes, reqsRes, convsRes] =
    await Promise.allSettled([
      api.listArtifacts(),
      api.listWikiPages(),
      api.listWorkflowDefinitions(),
      api.listProjects(),
      api.listRequirements(),
      api.listConversations(),
    ]);

  const items: ReferenceItem[] = [];

  if (artifactsRes.status === "fulfilled") {
    for (const a of artifactsRes.value.artifacts ?? []) {
      items.push({
        kind: "artifact",
        value: a.url,
        label: a.filename || a.url,
        detail: a.folder,
      });
    }
  }

  if (wikiRes.status === "fulfilled") {
    for (const p of wikiRes.value.pages ?? []) {
      items.push({
        kind: "wiki",
        value: `wiki:${p.path}`,
        label: p.title || p.path,
        detail: p.path,
      });
    }
  }

  if (workflowsRes.status === "fulfilled") {
    for (const w of workflowsRes.value.definitions ?? []) {
      items.push({
        kind: "workflow",
        value: `workflow:${w.workflowId}`,
        label: w.name || w.workflowId,
        detail: w.workflowId,
      });
    }
  }

  if (projectsRes.status === "fulfilled") {
    for (const p of projectsRes.value.projects ?? []) {
      items.push({
        kind: "project",
        value: `project:${p.projectId}`,
        label: p.name || p.projectId,
        detail: p.repoUrl ?? p.projectId,
      });
    }
  }

  if (reqsRes.status === "fulfilled") {
    for (const r of reqsRes.value.requirements ?? []) {
      items.push({
        kind: "requirement",
        value: `requirement:${r.requirementId}`,
        label: r.title || r.requirementId,
        detail: r.status,
      });
    }
  }

  if (convsRes.status === "fulfilled") {
    const list = (convsRes.value ?? [])
      .filter((c) => c.conversationId !== currentConversationId)
      .slice(0, 15);
    for (const c of list) {
      items.push({
        kind: "conversation",
        value: `conversation:${c.conversationId}`,
        label: c.title?.trim() || c.conversationId.slice(0, 12),
        detail: c.conversationId,
      });
    }
  }

  return items;
}

/** Filter references by optional category and case-insensitive substring query. */
export function filterReferences(
  items: readonly ReferenceItem[],
  query: string,
  kind: ReferenceKind | "all" = "all",
  limit = 24,
): ReferenceItem[] {
  const q = query.trim().toLowerCase();
  const matched = items.filter((item) => {
    if (kind !== "all" && item.kind !== kind) return false;
    if (!q) return true;
    return (
      item.value.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      (item.detail?.toLowerCase().includes(q) ?? false) ||
      item.kind.includes(q)
    );
  });
  return matched.slice(0, limit);
}

/** Insert a selected reference either by replacing an active `@query` token before
 *  the cursor, or by inserting directly at the cursor when opened via the toolbar button. */
export function applyReferenceInsertion(
  text: string,
  cursorPos: number,
  refValue: string,
  viaAtTrigger: boolean,
): { nextText: string; nextCursor: number } {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const before = text.slice(0, safeCursor);
  const after = text.slice(safeCursor);

  if (viaAtTrigger) {
    const replaced = before.replace(/(^|\s)@[^@\s]*$/, `$1${refValue} `);
    const nextText = `${replaced}${after}`;
    return { nextText, nextCursor: replaced.length };
  }

  const needsSpace = before.length > 0 && !/\s$/.test(before);
  const inserted = `${needsSpace ? " " : ""}${refValue} `;
  const nextText = `${before}${inserted}${after}`;
  return { nextText, nextCursor: before.length + inserted.length };
}
