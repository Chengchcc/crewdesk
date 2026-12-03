/** The workflow execution's own card: header states the workflow and its
 *  status, the body lists node progress and (at terminal) the verdict.
 *  Same CardKit skeleton the run cards use (schema 2.0, stable element_ids,
 *  streaming while live) so updateCard can patch in place. Pure: the model
 *  and the renderer are testable without Lark. */
export interface WorkflowCardNode {
  nodeId: string;
  status: string;
}

export interface WorkflowCardState {
  workflowId: string;
  status: string;
  nodes: ReadonlyArray<WorkflowCardNode>;
  outputSummary?: string;
  /** Set while a human node parks the execution: the card then carries
   *  approve/deny buttons that resolve it in place. */
  executionId?: string;
  waitingNodeId?: string;
}

const TEMPLATE_BY_STATUS: Record<string, string> = {
  running: "blue",
  waiting_human: "orange",
  success: "green",
  failure: "red",
};

function nodeMark(status: string): string {
  if (status === "completed") return "✅";
  if (status === "failed") return "❌";
  if (status === "running") return "▶️";
  if (status === "waiting_human") return "❓";
  return "▫️";
}

export function workflowCardModel(state: WorkflowCardState): {
  title: string;
  template: string;
  nodesMd: string;
  verdictMd: string;
} {
  const template = TEMPLATE_BY_STATUS[state.status] ?? "grey";
  const title = `workflow ${state.workflowId} · ${state.status}`;
  const nodesMd =
    state.nodes.length === 0
      ? "_还没跑到节点_"
      : state.nodes.map((n) => `- ${nodeMark(n.status)} ${n.nodeId}`).join("\n");
  const verdict =
    state.status === "success"
      ? "✅ 跑完了"
      : state.status === "failure"
        ? "❌ 失败了"
        : state.status === "waiting_human"
          ? "❓ 在等人工确认（到 Web 处理）"
          : "⏳ 跑着…";
  const verdictMd = state.outputSummary ? `${verdict}\n${state.outputSummary}` : verdict;
  return { title, template, nodesMd, verdictMd };
}

export function renderWorkflowCard(state: WorkflowCardState): Record<string, unknown> {
  const model = workflowCardModel(state);
  // CardKit requires streaming_mode to be off on interactive cards (waiting_human
  // carries approve/deny buttons) as well as terminal cards.
  const live = state.status === "running";
  const card: {
    schema: string;
    config: Record<string, unknown>;
    header: Record<string, unknown>;
    body: {
      direction: string;
      padding: string;
      vertical_spacing: string;
      elements: Array<Record<string, unknown>>;
    };
  } = {
    schema: "2.0",
    config: {
      ...(live ? { streaming_mode: true } : {}),
      update_multi: true,
      width_mode: "fill",
      enable_forward: false,
    },
    header: {
      title: { tag: "plain_text", content: model.title },
      template: model.template,
    },
    body: {
      direction: "vertical",
      padding: "12px 12px 12px 12px",
      vertical_spacing: "8px",
      elements: [
        { tag: "markdown", element_id: "wf_nodes", content: model.nodesMd },
        { tag: "markdown", element_id: "wf_verdict", content: model.verdictMd },
      ],
    },
  };
  if (state.status === "waiting_human" && state.executionId && state.waitingNodeId) {
    const base = {
      action: "workflow_human",
      executionId: state.executionId,
      nodeId: state.waitingNodeId,
    };
    card.body.elements.push(
      {
        tag: "button",
        element_id: "wf_approve",
        text: { tag: "plain_text", content: "批准" },
        type: "primary",
        behaviors: [{ type: "callback", value: { ...base, approved: true } }],
      },
      {
        tag: "button",
        element_id: "wf_deny",
        text: { tag: "plain_text", content: "拒绝" },
        type: "danger",
        behaviors: [{ type: "callback", value: { ...base, approved: false } }],
      },
      {
        tag: "button",
        element_id: "wf_handoff",
        text: { tag: "plain_text", content: "交回 Agent 接管" },
        type: "default",
        behaviors: [
          {
            type: "callback",
            value: {
              action: "workflow_handoff",
              executionId: state.executionId,
              nodeId: state.waitingNodeId,
            },
          },
        ],
      },
    );
  }
  return card;
}

// ─── Workflow lifecycle notification cards (AHP system alerts) ────────

export type WorkflowNoticeKind =
  | "waiting_human"
  | "needs_human"
  | "completed"
  | "failed"
  | "cancelled"
  | "circuit_open";

export interface ParsedWorkflowNotice {
  readonly kind: WorkflowNoticeKind;
  readonly workflowId: string;
  readonly executionId?: string;
  readonly nodeId?: string;
  readonly headline?: string;
  readonly bodyLines: readonly string[];
  readonly execPath?: string;
}

export interface WorkflowNoticeAction {
  readonly id: string;
  readonly label: string;
  readonly style: "primary" | "default" | "danger";
  readonly value: Record<string, unknown>;
}

export interface WorkflowNoticeCardInput {
  readonly notice: ParsedWorkflowNotice;
  readonly nodes?: ReadonlyArray<WorkflowCardNode>;
  readonly actions?: ReadonlyArray<WorkflowNoticeAction>;
  readonly webUrl?: string | null;
  readonly resolvedLabel?: string;
  readonly resolvedHeader?: { readonly prefix: string; readonly template: string };
}

const NOTICE_PREFIX_TO_KIND: ReadonlyArray<readonly [string, WorkflowNoticeKind]> = [
  ["【Workflow 等待人工确认】", "waiting_human"],
  ["【Workflow 完成 · 需要你裁决】", "needs_human"],
  ["【Workflow 完成】", "completed"],
  ["【Workflow 失败】", "failed"],
  ["【Workflow 已取消】", "cancelled"],
  ["【Workflow 定时熔断】", "circuit_open"],
];

const NOTICE_HEADER: Record<WorkflowNoticeKind, { prefix: string; template: string }> = {
  waiting_human: { prefix: "❓ 等待人工确认", template: "orange" },
  needs_human: { prefix: "⚖️ 巡检完成 · 需要你裁决", template: "orange" },
  completed: { prefix: "✅ 流程已完成", template: "green" },
  failed: { prefix: "❌ 流程执行失败", template: "red" },
  cancelled: { prefix: "⏹️ 流程已取消", template: "grey" },
  circuit_open: { prefix: "🔌 定时任务已熔断", template: "red" },
};

/** Parse a backend-authored `【Workflow ...】` system notification into
 *  structured fields so Lark can render it as a CardKit 2.0 interactive card. */
export function parseWorkflowNotice(raw: string): ParsedWorkflowNotice | null {
  const trimmed = raw.trim();
  const matched = NOTICE_PREFIX_TO_KIND.find(([prefix]) => trimmed.startsWith(prefix));
  if (!matched) return null;
  const [prefix, kind] = matched;
  const lines = trimmed.split(/\r?\n/);
  const firstLine = (lines[0] ?? "").slice(prefix.length).trim();

  // First token before `（`, `(`, `：` or whitespace is the workflowId.
  const idMatch = /^([A-Za-z0-9._-]+)(.*)$/.exec(firstLine);
  const workflowId = idMatch?.[1] ?? "workflow";
  const rest = (idMatch?.[2] ?? "").trim();

  const execMatch = /执行\s+([A-Za-z0-9_-]+)/.exec(rest);
  const nodeMatch = /节点\s+([^）)）\s,，]+)/.exec(rest);
  const executionId = execMatch?.[1];
  const nodeId = nodeMatch?.[1] && nodeMatch[1] !== "?" ? nodeMatch[1] : undefined;

  // Strip the leading `（执行 ...）` parenthetical to get any inline question / error text.
  const afterParen = rest
    .replace(/^（[^）]*）/, "")
    .replace(/^\([^)]*\)/, "")
    .trim();
  const inlineHeadline = afterParen
    .replace(/^[：:]\s*/, "")
    .replace(/^已结束[^：:。]*[：:。]?/, "")
    .trim();

  let execPath: string | undefined;
  const bodyLines: string[] = [];
  for (const line of lines.slice(1)) {
    const l = line.trim();
    if (l === "") continue;
    const urlMatch = /(\/workflows\/[^\s]+)/.exec(l);
    if (urlMatch) {
      execPath = urlMatch[1];
      if (l.startsWith("请在收件箱")) continue;
    }
    if (l.startsWith("详情：workflow://")) continue;
    bodyLines.push(l);
  }
  if (!execPath && executionId) {
    execPath = `/workflows/${encodeURIComponent(workflowId)}/executions/${encodeURIComponent(executionId)}`;
  }

  return {
    kind,
    workflowId,
    ...(executionId ? { executionId } : {}),
    ...(nodeId ? { nodeId } : {}),
    ...(inlineHeadline ? { headline: inlineHeadline } : {}),
    bodyLines,
    ...(execPath ? { execPath } : {}),
  };
}

/** Derive safe, 1-click Lark card buttons from a live `pendingHuman.form`.
 *  - Budget gate → `grant` / `reject`
 *  - Select/enum first question → one button per option (max 4), encoding the
 *    exact `{ answers: [{ id, selectedValues: [value] }] }` payload expected by
 *    `resolveHumanTask`.
 *  - No select options (free-text only) → no blind callback buttons (use Web button). */
function asObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

export function extractWorkflowNoticeGateActions(
  executionId: string,
  nodeId: string,
  pendingForm: unknown,
): WorkflowNoticeAction[] {
  const form = asObject(pendingForm);
  if (!form) return [];

  if (asObject(form.budgetGate) !== null) {
    return [
      {
        id: "wf_budget_grant",
        label: "批准额外返工 (+1)",
        style: "primary",
        value: {
          action: "workflow_human",
          executionId,
          nodeId,
          answer: { decision: "grant" },
          label: "批准额外返工 (+1)",
        },
      },
      {
        id: "wf_budget_reject",
        label: "拒绝并终止",
        style: "danger",
        value: {
          action: "workflow_human",
          executionId,
          nodeId,
          answer: { decision: "reject" },
          label: "拒绝并终止",
        },
      },
    ];
  }

  const questions = Array.isArray(form.questions) ? form.questions : [];
  let firstSelect: { id: string; options: Array<{ value: string; label: string }> } | null = null;
  for (const rawQ of questions) {
    const q = asObject(rawQ);
    if (!q || q.kind !== "select" || typeof q.id !== "string" || q.id === "") continue;
    if (!Array.isArray(q.options) || q.options.length === 0) continue;
    const opts: Array<{ value: string; label: string }> = [];
    for (const rawOpt of q.options) {
      const opt = asObject(rawOpt);
      if (!opt || typeof opt.value !== "string" || opt.value === "") continue;
      const label =
        typeof opt.label === "string" && opt.label.trim() !== "" ? opt.label.trim() : opt.value;
      opts.push({ value: opt.value, label });
    }
    if (opts.length > 0) {
      firstSelect = { id: q.id, options: opts };
      break;
    }
  }

  if (!firstSelect) return [];

  const out: WorkflowNoticeAction[] = [];
  for (const [idx, opt] of firstSelect.options.slice(0, 4).entries()) {
    const lower = opt.value.toLowerCase();
    const style: "primary" | "default" | "danger" =
      lower === "approve" || lower === "yes" || lower === "ship" || lower === "grant" || idx === 0
        ? "primary"
        : lower === "reject" || lower === "deny" || lower === "no" || lower === "cancel"
          ? "danger"
          : "default";
    out.push({
      id: `wf_opt_${idx}`,
      label: opt.label,
      style,
      value: {
        action: "workflow_human",
        executionId,
        nodeId,
        answer: { answers: [{ id: firstSelect.id, selectedValues: [opt.value] }] },
        label: opt.label,
      },
    });
  }
  return out;
}

export function renderWorkflowNoticeCard(input: WorkflowNoticeCardInput): Record<string, unknown> {
  const { notice } = input;
  const headerSpec = input.resolvedLabel
    ? (input.resolvedHeader ?? { prefix: "✅ 已处理人工确认", template: "green" })
    : NOTICE_HEADER[notice.kind];

  const metaParts: string[] = [];
  if (notice.executionId) metaParts.push(`执行 \`${notice.executionId.slice(0, 12)}\``);
  if (notice.nodeId) metaParts.push(`节点 \`${notice.nodeId}\``);

  const mdParts: string[] = [];
  if (metaParts.length > 0) mdParts.push(metaParts.join(" · "));
  if (input.nodes && input.nodes.length > 0) {
    const progress = input.nodes.map((n) => `${nodeMark(n.status)} \`${n.nodeId}\``).join(" → ");
    mdParts.push(progress);
  }
  if (notice.headline) mdParts.push(`**${notice.headline}**`);
  for (const line of notice.bodyLines) {
    mdParts.push(line);
  }
  if (input.resolvedLabel) {
    mdParts.push(`\n**处理结果**：✅ ${input.resolvedLabel}`);
  }

  const elements: Array<Record<string, unknown>> = [
    {
      tag: "markdown",
      element_id: "wf_notice_body",
      content: mdParts.join("\n"),
    },
  ];

  const jumpUrl =
    input.webUrl && notice.execPath
      ? `${input.webUrl.replace(/\/+$/, "")}${notice.execPath}`
      : input.webUrl
        ? `${input.webUrl.replace(/\/+$/, "")}/workflows/${encodeURIComponent(notice.workflowId)}`
        : null;

  let hasCallbacks = false;
  if (!input.resolvedLabel && notice.kind === "waiting_human") {
    if (input.actions?.length) {
      hasCallbacks = true;
      for (const act of input.actions) {
        elements.push({
          tag: "button",
          element_id: act.id,
          text: { tag: "plain_text", content: act.label },
          type: act.style,
          behaviors: [{ type: "callback", value: act.value }],
        });
      }
    }
    // ADR 0086 Decision 4: Always offer 1-click convergent → divergent handoff on
    // Lark waiting_human cards (including free-text gates without select options).
    if (notice.executionId && notice.nodeId) {
      hasCallbacks = true;
      elements.push({
        tag: "button",
        element_id: "wf_handoff",
        text: { tag: "plain_text", content: "交回 Agent 接管" },
        type: "default",
        behaviors: [
          {
            type: "callback",
            value: {
              action: "workflow_handoff",
              executionId: notice.executionId,
              nodeId: notice.nodeId,
            },
          },
        ],
      });
    }
  } else if (!input.resolvedLabel && notice.kind === "failed" && notice.executionId) {
    // ADR 0086 Decision 5: Offer 1-click per-node replay from the failed node.
    const failedNodeId = input.nodes?.find((n) => n.status === "failed")?.nodeId ?? notice.nodeId;
    if (failedNodeId && failedNodeId !== "start" && failedNodeId !== "end") {
      hasCallbacks = true;
      elements.push({
        tag: "button",
        element_id: "wf_replay",
        text: { tag: "plain_text", content: `从 ${failedNodeId} 重放` },
        type: "primary",
        behaviors: [
          {
            type: "callback",
            value: {
              action: "workflow_replay",
              executionId: notice.executionId,
              fromNodeId: failedNodeId,
            },
          },
        ],
      });
    }
  }

  if (jumpUrl) {
    elements.push({
      tag: "button",
      element_id: "wf_open_web",
      text: {
        tag: "plain_text",
        content:
          notice.kind === "waiting_human"
            ? hasCallbacks
              ? "在 Web 中查看报告 / 填写批注"
              : "前往 Web 审批处理"
            : notice.kind === "needs_human"
              ? "前往 Web 查看与裁决"
              : "在 Web 中查看执行详情",
      },
      type: hasCallbacks || input.resolvedLabel ? "default" : "primary",
      behaviors: [{ type: "open_url", default_url: jumpUrl }],
    });
  }

  return {
    schema: "2.0",
    config: {
      update_multi: true,
      width_mode: "fill",
      enable_forward: false,
    },
    header: {
      title: { tag: "plain_text", content: `${headerSpec.prefix} · ${notice.workflowId}` },
      template: headerSpec.template,
    },
    body: {
      direction: "vertical",
      padding: "12px 12px 12px 12px",
      vertical_spacing: "8px",
      elements,
    },
  };
}
