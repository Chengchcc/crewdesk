/** Lark Card JSON 2.0 renderer for conversation proposals.
 *
 *  Adapts Web chat's inline proposal cards to IM:
 *  - Concise, low-risk proposals (`agent_config`, `project_creation`,
 *    `project_update`) support 1-click Approve & Apply / Discard right on the
 *    Lark card, plus a Web link when the user wants to customize fields.
 *  - Complex code/graph proposals (`workflow_definition`) require visual/script
 *    verification on Web, so the card surfaces a clear summary + Web jump
 *    button instead of a blind 1-click approve button. */

export type LarkProposalKind =
  | "agent_config"
  | "workflow_definition"
  | "project_creation"
  | "project_update";

export interface LarkProposalItem {
  readonly id: string;
  readonly kind: LarkProposalKind;
  readonly targetId: string;
  readonly conversationId: string | null;
  readonly payload?: unknown;
  readonly status: "pending" | "adopted" | "discarded";
  readonly resolutionSummary: string | null;
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

function strOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Whether a proposal is safe and ergonomic for 1-click adoption inside Lark.
 *  Workflow definitions may carry executable scripts or cron triggers that
 *  need Web-side validation/sandbox testing before adoption. */
export function canAdoptInLarkCard(proposal: Pick<LarkProposalItem, "kind">): boolean {
  return proposal.kind !== "workflow_definition";
}

export function proposalKindLabel(proposal: Pick<LarkProposalItem, "kind" | "targetId">): string {
  if (proposal.kind === "agent_config") {
    return proposal.targetId === "new" ? "新成员" : "成员配置";
  }
  if (proposal.kind === "project_creation") return "新建项目";
  if (proposal.kind === "project_update") return "项目变更";
  return "流程定义";
}

export function proposalDisplayTitle(
  proposal: Pick<LarkProposalItem, "kind" | "targetId" | "payload">,
): string {
  const obj = asObject(proposal.payload);
  if (proposal.kind === "workflow_definition") {
    const def = asObject(obj.definition);
    const meta = asObject(def.meta ?? obj.meta);
    const name = strOf(meta.name);
    if (name) return name;
  }
  return strOf(obj.name) || proposal.targetId;
}

export function proposalSummaryLines(
  proposal: Pick<LarkProposalItem, "kind" | "payload">,
): string[] {
  const obj = asObject(proposal.payload);
  const lines: string[] = [];
  if (proposal.kind === "agent_config") {
    const runtime = asObject(obj.runtime_config);
    const role = strOf(obj.role);
    const desc = strOf(obj.description);
    const harness = strOf(runtime.harness ?? obj.harness);
    const model = strOf(runtime.model ?? obj.model);
    const effort = strOf(runtime.reasoning_effort ?? obj.reasoningEffort);
    const perm = strOf(runtime.permission_mode ?? obj.permissionMode);
    if (role) lines.push(`- 角色：\`${role}\``);
    if (harness) lines.push(`- 运行引擎：\`${harness}\``);
    if (model) lines.push(`- 模型：\`${model}\``);
    if (effort) lines.push(`- 思考强度：\`${effort}\``);
    if (perm) lines.push(`- 权限模式：\`${perm}\``);
    if (desc) lines.push(`- 简介：${desc.slice(0, 140)}`);
    const soul = strOf(obj.soul);
    if (soul) {
      const excerpt = soul.length > 260 ? `${soul.slice(0, 260)}…` : soul;
      lines.push(`- SOUL.md 预览：\n\`\`\`\n${excerpt}\n\`\`\``);
    }
    return lines;
  }
  if (proposal.kind === "project_creation" || proposal.kind === "project_update") {
    const repo = strOf(obj.repoUrl);
    const branch = strOf(obj.defaultBranch);
    if (repo) lines.push(`- 仓库：\`${repo}\``);
    if (branch) lines.push(`- 分支：\`${branch}\``);
    if (Array.isArray(obj.attachTo) && obj.attachTo.length > 0) {
      const members = obj.attachTo.filter((x): x is string => typeof x === "string");
      if (members.length > 0) lines.push(`- 关联成员：${members.join("、")}`);
    }
    return lines;
  }
  // workflow_definition
  const def = Object.keys(asObject(obj.definition)).length > 0 ? asObject(obj.definition) : obj;
  const nodes = Array.isArray(def.nodes) ? def.nodes.length : 0;
  const edges = Array.isArray(def.edges) ? def.edges.length : 0;
  lines.push(`- 流程结构：${nodes} 个节点 · ${edges} 条连线`);
  if (Array.isArray(obj.requiresApprovalFor) && obj.requiresApprovalFor.length > 0) {
    lines.push(`- 需审批项：${obj.requiresApprovalFor.join("、")}`);
  }
  const summary = strOf(obj.summary);
  if (summary) lines.push(`- 变更说明：${summary.slice(0, 160)}`);
  return lines;
}

export function proposalWebPath(
  proposal: Pick<LarkProposalItem, "kind" | "targetId" | "conversationId">,
): string {
  if (proposal.conversationId) {
    return `/chat/${encodeURIComponent(proposal.conversationId)}`;
  }
  if (proposal.kind === "workflow_definition") {
    return `/workflows/${encodeURIComponent(proposal.targetId)}?edit=1`;
  }
  if (proposal.kind === "agent_config") {
    return `/team/${encodeURIComponent(proposal.targetId)}/edit`;
  }
  return "/requirements?tab=proposals";
}

export function proposalWebUrl(
  webBase: string | null,
  proposal: Pick<LarkProposalItem, "kind" | "targetId" | "conversationId">,
): string | null {
  if (!webBase) return null;
  const base = webBase.replace(/\/+$/, "");
  return `${base}${proposalWebPath(proposal)}`;
}

export function renderProposalCard(
  proposal: LarkProposalItem,
  opts: { webUrl: string | null },
): Record<string, unknown> {
  const kindLabel = proposalKindLabel(proposal);
  const title = proposalDisplayTitle(proposal);
  const template =
    proposal.status === "adopted" ? "green" : proposal.status === "discarded" ? "grey" : "orange";
  const headerPrefix =
    proposal.status === "adopted"
      ? "✅ 已采纳提案"
      : proposal.status === "discarded"
        ? "🗑️ 已丢弃提案"
        : "📋 待确认提案";
  const summaryLines = proposalSummaryLines(proposal);
  const bodyParts = [`**${title}**`, ...summaryLines];

  const jumpUrl = proposalWebUrl(opts.webUrl, proposal);

  if (proposal.status === "pending") {
    if (!canAdoptInLarkCard(proposal)) {
      bodyParts.push(
        jumpUrl
          ? "\n⚠️ 流程定义变更（含节点/脚本/定时任务）需要在 Web 端校验后再采纳，请点击下方按钮前往 Web 预览审批。"
          : `\n⚠️ 流程定义变更（含节点/脚本/定时任务）需要在 Web 端校验后再采纳，请前往 Web 控制台打开 \`${proposalWebPath(proposal)}\` 预览审批。`,
      );
    }
  } else if (proposal.resolutionSummary) {
    bodyParts.push(`\n**处理结果**：${proposal.resolutionSummary}`);
  }

  const elements: Array<Record<string, unknown>> = [
    {
      tag: "markdown",
      element_id: "proposal_body",
      content: bodyParts.join("\n"),
    },
  ];

  if (proposal.status === "pending") {
    if (canAdoptInLarkCard(proposal)) {
      elements.push({
        tag: "button",
        element_id: "proposal_adopt",
        text: { tag: "plain_text", content: "同意并应用" },
        type: "primary",
        behaviors: [
          {
            type: "callback",
            value: {
              action: "proposal_decision",
              proposalId: proposal.id,
              decision: "adopted",
            },
          },
        ],
      });
    }
    if (jumpUrl) {
      elements.push({
        tag: "button",
        element_id: "proposal_open_web",
        text: {
          tag: "plain_text",
          content: canAdoptInLarkCard(proposal) ? "在 Web 中细调" : "前往 Web 预览与审批",
        },
        type: canAdoptInLarkCard(proposal) ? "default" : "primary",
        behaviors: [{ type: "open_url", default_url: jumpUrl }],
      });
    }
    elements.push({
      tag: "button",
      element_id: "proposal_discard",
      text: { tag: "plain_text", content: "丢弃" },
      type: "danger",
      behaviors: [
        {
          type: "callback",
          value: {
            action: "proposal_decision",
            proposalId: proposal.id,
            decision: "discarded",
          },
        },
      ],
    });
  } else if (jumpUrl) {
    elements.push({
      tag: "button",
      element_id: "proposal_view_web",
      text: { tag: "plain_text", content: "在 Web 中查看" },
      type: "default",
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
      title: { tag: "plain_text", content: `${headerPrefix} · ${kindLabel}` },
      template,
    },
    body: {
      direction: "vertical",
      padding: "12px 12px 12px 12px",
      vertical_spacing: "8px",
      elements,
    },
  };
}
