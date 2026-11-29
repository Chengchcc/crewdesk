import { parseEnv } from "@chengchenccc/config";
import { type PendingWorkflowDraft, WorkflowList } from "@/components/workflow/WorkflowList";
import { proposalTitle } from "@/features/proposals/describe";
import { workflowCard } from "@/features/workflow/list-facts";
import { createServerClient, unwrap } from "@/lib/client";

export const dynamic = "force-dynamic";

/** The entry page. Each workflow is read three times on the server: its row, its definition (for
 *  the counts and the trigger) and its runs (for the last one). Also surfaces unsaved pending
 *  `workflow_definition` proposals created by PA `/workflow_design` so users can reopen them
 *  even after refreshing. */
export default async function AgenticWorkflowListPage() {
  const env = parseEnv(process.env);
  const client = createServerClient(env.BACKEND_URL, env.BACKEND_AUTH_TOKEN);
  const [list, pendingRes] = await Promise.all([
    unwrap(client.api["workflow-definitions"].get()).catch(() => null),
    unwrap(client.api.proposals.pending.get({ query: { kind: "workflow_definition" } })).catch(
      () => null,
    ),
  ]);
  if (list === null) {
    return <WorkflowList cards={null} pendingDrafts={[]} />;
  }
  const savedIds = new Set(list.definitions.map((d) => d.workflowId));
  const pendingDrafts: PendingWorkflowDraft[] = (pendingRes?.proposals ?? [])
    .filter((p) => !savedIds.has(p.targetId))
    .map((p) => ({
      proposalId: p.id,
      workflowId: p.targetId,
      name: proposalTitle("workflow_definition", p.payload) ?? p.targetId,
      createdAt: p.createdAt,
    }));

  const cards = await Promise.all(
    list.definitions.map(async (row) => {
      const definitionRead = await unwrap(
        client.api["workflow-definitions"]({ workflowId: row.workflowId }).get(),
      ).catch(() => null);
      const runsRead = await unwrap(
        client.api["workflow-executions"].get({ query: { workflowId: row.workflowId } }),
      ).catch(() => null);
      const definition = definitionRead === null ? null : definitionRead.definition;
      const executions = runsRead === null ? [] : runsRead.executions;
      return workflowCard(row, definition, executions);
    }),
  );
  return <WorkflowList cards={cards} pendingDrafts={pendingDrafts} />;
}
