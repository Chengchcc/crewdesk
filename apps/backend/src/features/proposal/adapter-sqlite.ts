import type { Database } from "bun:sqlite";
import { AGENT_DRAFT_ID } from "@chengchenccc/api-contract";
import { and, desc, eq, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "../../infra/db/schema.js";
import type { ProposalRow } from "./domain.js";
import type { ProposalPort } from "./ports.js";

function draftNameOf(payloadJson: string): string | null {
  try {
    const parsed = JSON.parse(payloadJson) as { name?: unknown } | null;
    if (typeof parsed?.name === "string" && parsed.name.trim() !== "") {
      return parsed.name.trim().toLowerCase();
    }
  } catch {
    /* ignore malformed json */
  }
  return null;
}

export function sqliteProposalAdapter(db: Database): ProposalPort {
  const d = drizzle(db, { schema, casing: "snake_case" });

  return {
    insert(row) {
      d.insert(schema.proposal)
        .values({
          id: row.id,
          kind: row.kind,
          targetId: row.targetId,
          payload: row.payload,
          conversationId: row.conversationId ?? null,
          resolutionSummary: null,
          status: "pending",
          resolvedAt: null,
          createdAt: row.createdAt,
        })
        .run();
    },

    getPendingById(id: string): ProposalRow | null {
      return (
        d
          .select()
          .from(schema.proposal)
          .where(and(eq(schema.proposal.id, id), eq(schema.proposal.status, "pending")))
          .get() ?? null
      );
    },

    listPending(kind?: string): ProposalRow[] {
      const where =
        kind === undefined
          ? eq(schema.proposal.status, "pending")
          : and(eq(schema.proposal.kind, kind), eq(schema.proposal.status, "pending"));
      return d
        .select()
        .from(schema.proposal)
        .where(where)
        .orderBy(desc(schema.proposal.createdAt))
        .limit(200)
        .all();
    },

    listForConversation(conversationId: string, limit = 50): ProposalRow[] {
      return d
        .select()
        .from(schema.proposal)
        .where(eq(schema.proposal.conversationId, conversationId))
        .orderBy(desc(schema.proposal.createdAt))
        .limit(limit)
        .all();
    },

    latestPending(kind, targetId): ProposalRow | null {
      return (
        d
          .select()
          .from(schema.proposal)
          .where(
            and(
              eq(schema.proposal.kind, kind),
              eq(schema.proposal.targetId, targetId),
              eq(schema.proposal.status, "pending"),
            ),
          )
          .orderBy(desc(schema.proposal.createdAt))
          .get() ?? null
      );
    },

    resolve(id, status, resolvedAt, payload, resolutionSummary) {
      // Read first, then write: SQLite here is one writer in one process, and the read is what
      // answers "was this still pending" — bun-sqlite's run() reports no affected rows.
      const pending = d
        .select()
        .from(schema.proposal)
        .where(and(eq(schema.proposal.id, id), eq(schema.proposal.status, "pending")))
        .get();
      if (!pending) return false;
      const resolved = {
        status,
        resolvedAt,
        ...(resolutionSummary !== undefined ? { resolutionSummary } : {}),
      };
      const applied = payload === undefined ? resolved : { ...resolved, payload };
      d.update(schema.proposal).set(applied).where(eq(schema.proposal.id, id)).run();
      if (status === "adopted") {
        // Supersede older pending proposals for the same (kind, targetId) so
        // adopting the latest proposal never leaves stale duplicates in the inbox.
        // Exception: multiple distinct new-member drafts share targetId="new", so
        // only supersede other "new" drafts with the SAME member name.
        if (pending.kind === "agent_config" && pending.targetId === AGENT_DRAFT_ID) {
          const adoptedName = draftNameOf(payload ?? pending.payload);
          if (adoptedName !== null) {
            const siblings = d
              .select()
              .from(schema.proposal)
              .where(
                and(
                  eq(schema.proposal.kind, pending.kind),
                  eq(schema.proposal.targetId, pending.targetId),
                  eq(schema.proposal.status, "pending"),
                  ne(schema.proposal.id, id),
                ),
              )
              .all();
            for (const sib of siblings) {
              if (draftNameOf(sib.payload) === adoptedName) {
                d.update(schema.proposal)
                  .set({
                    status: "discarded",
                    resolvedAt,
                    resolutionSummary: "Superseded by adopted proposal with the same name",
                  })
                  .where(eq(schema.proposal.id, sib.id))
                  .run();
              }
            }
          }
        } else {
          d.update(schema.proposal)
            .set({ status: "discarded", resolvedAt })
            .where(
              and(
                eq(schema.proposal.kind, pending.kind),
                eq(schema.proposal.targetId, pending.targetId),
                eq(schema.proposal.status, "pending"),
                ne(schema.proposal.id, id),
              ),
            )
            .run();
        }
      }
      return true;
    },
  };
}
