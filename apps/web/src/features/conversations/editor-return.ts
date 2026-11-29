import { proposalTitle } from "@/features/proposals/describe";
import {
  owningEditorHref,
  PROPOSAL_KIND_LABELS,
  resourcePageHref,
} from "@/features/proposals/queries";
import type { PendingProposalRow, ProposalKindName } from "@/lib/api";

export interface EditorReturnLink {
  readonly href: string;
  readonly label: string;
  readonly isDraft: boolean;
}

export interface EditorProposalLink {
  readonly id: string;
  readonly kind: ProposalKindName;
  readonly kindLabel: string;
  readonly targetId: string;
  readonly title: string;
  readonly href: string;
}

const ORIGIN_TO_PROPOSAL_KINDS: Readonly<Record<string, readonly ProposalKindName[]>> = {
  "editor:workflow": ["workflow_definition"],
  "editor:member": ["agent_config"],
  "editor:project": ["project_creation", "project_update"],
};

function proposalLinkFor(
  p: PendingProposalRow,
  projectId: string | null | undefined,
): EditorProposalLink {
  const editorHref = owningEditorHref(p);
  const fallbackHref =
    p.kind === "project_update" && projectId
      ? `/team/projects/${encodeURIComponent(projectId)}`
      : (resourcePageHref(p.kind) ?? "/requirements?tab=proposals");
  const title = proposalTitle(p.kind, p.payload) ?? p.targetId;
  return {
    id: p.id,
    kind: p.kind,
    kindLabel: PROPOSAL_KIND_LABELS[p.kind],
    targetId: p.targetId,
    title,
    href: editorHref ?? fallbackHref,
  };
}

/** Resolve the bidirectional "return to owning editor" navigation for a
 *  conversation opened at `/chat/[conversationId]`.
 *
 *  - For `editor:*` sessions (workflow_design, member_manage, project_manage,
 *    requirement), returns a `primary` header link that points straight to the
 *    newest matching pending proposal's editor (e.g. `/workflows/artifact-gc?edit=1`
 *    or `/team/new/edit`), falling back to the owning resource page.
 *  - Also returns all matching pending proposals (or all pending proposals for
 *    non-editor chats when any exist) so the Context Panel always offers a
 *    1-click jump back to review/save drafts. */
export function resolveEditorReturn(input: {
  origin?: string | null;
  pendingProposals: readonly PendingProposalRow[];
  projectId?: string | null;
  currentRequirementId?: string | null;
}): {
  primary: EditorReturnLink | null;
  proposals: EditorProposalLink[];
} {
  const origin = input.origin ?? null;
  const matchingKinds = origin ? ORIGIN_TO_PROPOSAL_KINDS[origin] : undefined;
  const matching = matchingKinds
    ? input.pendingProposals.filter((p) => matchingKinds.includes(p.kind))
    : input.pendingProposals;
  const sorted = [...matching].sort((a, b) => b.createdAt - a.createdAt);
  const proposals = sorted.map((p) => proposalLinkFor(p, input.projectId));
  const newest = proposals[0];

  if (origin === "editor:workflow") {
    return {
      primary: newest
        ? { href: newest.href, label: newest.title, isDraft: true }
        : { href: "/workflows", label: "Back to Workflows", isDraft: false },
      proposals,
    };
  }
  if (origin === "editor:member") {
    return {
      primary: newest
        ? { href: newest.href, label: newest.title, isDraft: true }
        : { href: "/team", label: "Back to Team", isDraft: false },
      proposals,
    };
  }
  if (origin === "editor:project") {
    const projectHref = input.projectId
      ? `/team/projects/${encodeURIComponent(input.projectId)}`
      : "/team/projects";
    return {
      primary: newest
        ? { href: newest.href, label: newest.title, isDraft: true }
        : { href: projectHref, label: "Back to Projects", isDraft: false },
      proposals,
    };
  }
  if (origin === "editor:requirement") {
    const reqHref = input.currentRequirementId
      ? `/requirements/${encodeURIComponent(input.currentRequirementId)}`
      : "/requirements";
    return {
      primary: { href: reqHref, label: "Back to Requirements", isDraft: false },
      proposals: [],
    };
  }

  return { primary: null, proposals };
}
