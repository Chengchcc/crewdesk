import { describe, expect, test } from "bun:test";
import {
  extractWorkflowNoticeGateActions,
  parseWorkflowNotice,
  renderWorkflowCard,
  renderWorkflowNoticeCard,
  workflowCardModel,
} from "./workflow-card.js";

describe("workflow card model", () => {
  test("statuses map to templates and verdicts, nodes to marks", () => {
    const m = workflowCardModel({
      workflowId: "wf-a",
      status: "running",
      nodes: [
        { nodeId: "scan", status: "completed" },
        { nodeId: "report", status: "running" },
        { nodeId: "ask", status: "waiting_human" },
        { nodeId: "gone", status: "failed" },
        { nodeId: "later", status: "pending" },
      ],
    });
    expect(m.template).toBe("blue");
    expect(m.nodesMd).toContain("✅ scan");
    expect(m.nodesMd).toContain("▶️ report");
    expect(m.nodesMd).toContain("❓ ask");
    expect(m.nodesMd).toContain("❌ gone");
    expect(m.nodesMd).toContain("▫️ later");
    expect(m.verdictMd).toContain("跑着");
    expect(workflowCardModel({ workflowId: "w", status: "success", nodes: [] }).template).toBe(
      "green",
    );
    expect(
      workflowCardModel({ workflowId: "w", status: "failure", nodes: [] }).verdictMd,
    ).toContain("失败");
    expect(workflowCardModel({ workflowId: "w", status: "weird", nodes: [] }).template).toBe(
      "grey",
    );
  });

  test("the rendered card keeps stable element ids and freezes when terminal", () => {
    const live = renderWorkflowCard({ workflowId: "wf-a", status: "running", nodes: [] });
    expect(live.config).toMatchObject({ streaming_mode: true, update_multi: true });
    const term = renderWorkflowCard({
      workflowId: "wf-a",
      status: "success",
      nodes: [],
      outputSummary: "输出：{}",
    });
    expect((term.config as Record<string, unknown>).streaming_mode).toBeUndefined();
    expect(JSON.stringify(term)).toContain("wf_nodes");
    expect(JSON.stringify(term)).toContain("wf_verdict");
    expect(JSON.stringify(term)).toContain("输出：{}");
  });
});

describe("workflow card human buttons", () => {
  test("a waiting card carries approve/deny wired to the execution", () => {
    const card = renderWorkflowCard({
      workflowId: "wf-a",
      status: "waiting_human",
      nodes: [{ nodeId: "ask", status: "waiting_human" }],
      executionId: "e_1",
      waitingNodeId: "ask",
    });
    const elements = JSON.stringify(card);
    expect(elements).toContain("wf_approve");
    expect(elements).toContain("wf_deny");
    expect(elements).toContain("workflow_human");
    expect(elements).toContain("e_1");
    // Running cards never carry the buttons.
    expect(
      JSON.stringify(renderWorkflowCard({ workflowId: "wf-a", status: "running", nodes: [] })),
    ).not.toContain("wf_approve");
  });
});

describe("workflow lifecycle notice cards", () => {
  test("parses waiting_human, needs_human, failed, and circuit_open notices", () => {
    const waiting = parseWorkflowNotice(
      [
        "【Workflow 等待人工确认】novel-chapter-pipeline（执行 ex123，节点 author_review）：请终审第10章",
        "结论：PASS｜已自动返工 1 轮｜文件：drafts/vol3-ch10.md",
        "摘要：返工全部落实，判 PASS。",
        "请在收件箱 / Workflow 页面处理：/workflows/novel-chapter-pipeline/executions/ex123",
      ].join("\n"),
    );
    expect(waiting).toEqual({
      kind: "waiting_human",
      workflowId: "novel-chapter-pipeline",
      executionId: "ex123",
      nodeId: "author_review",
      headline: "请终审第10章",
      bodyLines: [
        "结论：PASS｜已自动返工 1 轮｜文件：drafts/vol3-ch10.md",
        "摘要：返工全部落实，判 PASS。",
      ],
      execPath: "/workflows/novel-chapter-pipeline/executions/ex123",
    });

    const adjudicate = parseWorkflowNotice(
      [
        "【Workflow 完成 · 需要你裁决】novel-continuity-check（执行 ex9）",
        "待裁决：缺少第9章闸门B回写卡",
        "详情：workflow://novel-continuity-check/runs/ex9",
      ].join("\n"),
    );
    expect(adjudicate?.kind).toBe("needs_human");
    expect(adjudicate?.execPath).toBe("/workflows/novel-continuity-check/executions/ex9");
    expect(adjudicate?.bodyLines).toEqual(["待裁决：缺少第9章闸门B回写卡"]);

    const failed = parseWorkflowNotice("【Workflow 失败】wf-x（执行 ex2）失败：timeout");
    expect(failed?.kind).toBe("failed");
    expect(failed?.executionId).toBe("ex2");
    expect(failed?.headline).toBe("失败：timeout");

    expect(parseWorkflowNotice("普通对话消息")).toBeNull();
  });

  test("extractWorkflowNoticeGateActions maps select forms and budget gates to workflow_human buttons", () => {
    const selectActions = extractWorkflowNoticeGateActions("ex123", "author_review", {
      questions: [
        {
          id: "decision",
          kind: "select",
          options: [
            { value: "approve", label: "approve" },
            { value: "revise", label: "revise" },
            { value: "hold", label: "hold" },
          ],
        },
        { id: "notes", kind: "text" },
      ],
    });
    expect(selectActions).toHaveLength(3);
    expect(selectActions[0]).toMatchObject({
      label: "approve",
      style: "primary",
      value: {
        action: "workflow_human",
        executionId: "ex123",
        nodeId: "author_review",
        answer: { answers: [{ id: "decision", selectedValues: ["approve"] }] },
        label: "approve",
      },
    });

    const budgetActions = extractWorkflowNoticeGateActions("ex123", "build#budget", {
      budgetGate: { nodeId: "build", maxAttempts: 2 },
    });
    expect(budgetActions.map((a) => a.id)).toEqual(["wf_budget_grant", "wf_budget_reject"]);

    expect(
      extractWorkflowNoticeGateActions("ex123", "free_text", {
        questions: [{ id: "reason", kind: "text" }],
      }),
    ).toEqual([]);
  });

  test("renderWorkflowNoticeCard renders interactive buttons while waiting and freezes on resolution", () => {
    const notice = parseWorkflowNotice(
      "【Workflow 等待人工确认】novel-chapter-pipeline（执行 ex123，节点 author_review）：请终审\n请在收件箱 / Workflow 页面处理：/workflows/novel-chapter-pipeline/executions/ex123",
    )!;
    const actions = extractWorkflowNoticeGateActions("ex123", "author_review", {
      questions: [
        { id: "decision", kind: "select", options: [{ value: "approve", label: "批准" }] },
      ],
    });
    const pendingCard = renderWorkflowNoticeCard({
      notice,
      nodes: [
        { nodeId: "draft_chapter", status: "completed" },
        { nodeId: "author_review", status: "waiting_human" },
      ],
      actions,
      webUrl: "https://crew.example.com",
    });
    const pendingJson = JSON.stringify(pendingCard);
    expect(pendingJson).toContain("orange");
    expect(pendingJson).toContain("workflow_human");
    expect(pendingJson).toContain("workflow_handoff");
    expect(pendingJson).toContain("交回 Agent 接管");
    expect(pendingJson).toContain(
      "https://crew.example.com/workflows/novel-chapter-pipeline/executions/ex123",
    );
    expect(pendingJson).toContain("✅ `draft_chapter` → ❓ `author_review`");

    const resolvedCard = renderWorkflowNoticeCard({
      notice,
      actions,
      webUrl: "https://crew.example.com",
      resolvedLabel: "批准",
    });
    const resolvedJson = JSON.stringify(resolvedCard);
    expect(resolvedJson).toContain("green");
    expect(resolvedJson).toContain("已处理");
    expect(resolvedJson).not.toContain("workflow_human");
    expect(resolvedJson).not.toContain("workflow_handoff");

    // Failed notice cards expose 1-click replay from the failed node.
    const failedNotice = parseWorkflowNotice("【Workflow 失败】wf-x（执行 ex9）失败：boom")!;
    const failedCard = renderWorkflowNoticeCard({
      notice: failedNotice,
      nodes: [
        { nodeId: "prep", status: "completed" },
        { nodeId: "draft", status: "failed" },
      ],
      webUrl: "https://crew.example.com",
    });
    const failedJson = JSON.stringify(failedCard);
    expect(failedJson).toContain("workflow_replay");
    expect(failedJson).toContain("从 draft 重放");
  });
});
