import { Elysia, t } from "elysia";
import { DomainError } from "../../infra/domain-errors.js";
import { parseBoundedLimit } from "../../infra/http-utils.js";
import { type ApplyDeps, applyProposal, ProposalNotApplicable, reviewedPayload } from "./apply.js";
import { isProposalKind, type PendingProposal, type ProposalApplyResult } from "./domain.js";
import type { ProposalService } from "./service.js";

export interface ProposalRouteHooks {
  /** Called best-effort after a proposal is adopted or discarded so its
   *  originating conversation can record the decision into the ledger. */
  onResolved?: (info: {
    proposal: PendingProposal;
    decision: "adopted" | "discarded";
    result: ProposalApplyResult | null;
    summary: string;
  }) => Promise<void> | void;
}

function summarizeDecision(
  proposal: PendingProposal,
  decision: "adopted" | "discarded",
  result: ProposalApplyResult | null,
): string {
  const payload =
    proposal.payload && typeof proposal.payload === "object"
      ? (proposal.payload as Record<string, unknown>)
      : {};
  const fallbackName =
    typeof payload.name === "string" && payload.name.trim() !== ""
      ? payload.name.trim()
      : proposal.targetId;
  if (decision === "discarded") {
    return `Discarded ${proposal.kind} "${fallbackName}"`;
  }
  if (result) {
    const noun =
      result.resourceKind === "agent"
        ? "member"
        : result.resourceKind === "project"
          ? "project"
          : "workflow";
    const verb =
      result.action === "created" ? "Created" : result.action === "updated" ? "Updated" : "Saved";
    return `${verb} ${noun} "${result.label}" (id: ${result.resourceId})`;
  }
  return `Adopted ${proposal.kind} "${fallbackName}"`;
}

/** The two edges a page needs: read the pending proposal for a target, and say what it did with
 *  it. The decision has its own first segment instead of living under `proposals/:id`: two paths
 *  that differ only in a second parameter collapse into one route in a typed client, and the
 *  decision travels in the body anyway. */
export function proposalRoutes(
  service: ProposalService,
  apply?: ApplyDeps,
  hooks?: ProposalRouteHooks,
) {
  // Single-flight guard per proposal id so two concurrent adopt clicks cannot
  // both execute side effects (e.g. creating a project twice) before resolve().
  const inFlight = new Set<string>();
  return new Elysia()
    .get(
      "/api/proposals/pending",
      ({ query }) => {
        const all = service.pendingAll(
          query.kind !== undefined && isProposalKind(query.kind) ? query.kind : undefined,
        );
        const limit = parseBoundedLimit(query.limit, 200, 500);
        return { proposals: all.slice(0, limit) };
      },
      {
        query: t.Object({
          kind: t.Optional(t.String()),
          limit: t.Optional(t.String()),
        }),
      },
    )
    .get("/api/conversations/:id/proposals", ({ params: { id } }) => ({
      proposals: service.listForConversation(id, 50),
    }))
    .get("/api/proposals/:kind/:targetId", ({ params, set }) => {
      if (!isProposalKind(params.kind)) {
        set.status = 400;
        return { error: "unknown proposal kind" };
      }
      return { proposal: service.pending(params.kind, params.targetId) };
    })
    .post(
      "/api/proposal-decisions/:id",
      async ({ body, params, set }) => {
        const decision = body.decision;
        if (decision !== "adopted" && decision !== "discarded") {
          set.status = 400;
          return { error: "decision must be adopted or discarded" };
        }
        if (inFlight.has(params.id)) {
          set.status = 409;
          return { error: "this proposal is already being processed" };
        }
        inFlight.add(params.id);
        try {
          // "adopted" must MEAN applied: apply first, and leave the row pending when the
          // application fails (measured 2026-11-23: the endpoint answered ok while the
          // config was untouched).
          const pending = service.pendingById(params.id);
          if (pending === null) {
            // A page that adopts after another one already did: the row is not pending any more.
            set.status = 409;
            return { error: "this proposal is no longer pending" };
          }
          // A page that let the human review the suggestion in a form sends what they saved:
          // that is what gets applied, and what the row records from then on.
          const applied = reviewedPayload(pending.kind, pending.payload, body.payload);
          let result: ProposalApplyResult | null = null;
          if (decision === "adopted" && apply !== undefined) {
            try {
              result = await applyProposal({
                kind: pending.kind,
                targetId: pending.targetId,
                payload: applied,
                deps: apply,
              });
            } catch (err) {
              if (err instanceof ProposalNotApplicable) {
                set.status = 400;
                return { error: err.message };
              }
              if (err instanceof DomainError) {
                set.status = err.status;
                return { error: err.message };
              }
              console.error(`[proposal] apply failed for ${params.id}:`, err);
              set.status = 500;
              return { error: "Failed to apply proposal" };
            }
          }
          const summary = summarizeDecision(pending, decision, result);
          const recorded = decision === "adopted" ? applied : undefined;
          if (!service.resolve(params.id, decision, recorded, summary)) {
            set.status = 409;
            return { error: "this proposal is no longer pending" };
          }
          if (hooks?.onResolved) {
            try {
              await hooks.onResolved({ proposal: pending, decision, result, summary });
            } catch (err) {
              console.error(`[proposal] onResolved hook failed for ${params.id}:`, err);
            }
          }
          return { ok: true, result, summary };
        } finally {
          inFlight.delete(params.id);
        }
      },
      {
        body: t.Object({
          decision: t.Optional(t.String()),
          payload: t.Optional(t.Unknown()),
        }),
      },
    );
}
