"use client";

import type { JsonLogicRule, WorkflowDefinition, WorkflowNode } from "@chengchenccc/workflow";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";

type CondRow = { op: "==" | "!=" | ">" | "<" | "exists"; left: string; right: string };

function updateEdge(
  def: WorkflowDefinition,
  edgeIndex: number,
  patch: Record<string, unknown>,
): WorkflowDefinition {
  return {
    ...def,
    edges: def.edges.map((e, i) => (i === edgeIndex ? ({ ...e, ...patch } as typeof e) : e)),
  };
}

function parseWhenToRows(when: unknown): { combine: "and" | "or"; rows: CondRow[] } {
  const w = when as Record<string, unknown> | undefined;
  if (!w || Object.keys(w).length === 0) return { combine: "and", rows: [] };
  const mapClause = (c: Record<string, unknown>): CondRow => {
    const op = Object.keys(c)[0] ?? "==";
    const args = (c[op] as unknown[] | undefined) ?? [];
    const left =
      typeof args[0] === "object" && args[0]
        ? String((args[0] as { var?: string }).var ?? "")
        : String(args[0] ?? "");
    return { op: op as CondRow["op"], left, right: String(args[1] ?? "") };
  };
  if (Array.isArray(w.and)) {
    return { combine: "and", rows: (w.and as Array<Record<string, unknown>>).map(mapClause) };
  }
  if (Array.isArray(w.or)) {
    return { combine: "or", rows: (w.or as Array<Record<string, unknown>>).map(mapClause) };
  }
  return { combine: "and", rows: [mapClause(w)] };
}

/** Extract valid `var` paths declared on a node (`<nodeId>.output.<field>`). */
function nodeOutputKeys(node: WorkflowNode): string[] {
  const out = (node as { output?: unknown }).output;
  if (Array.isArray(out)) {
    return out
      .map((f) =>
        typeof f === "object" && f && "key" in f ? String((f as { key: unknown }).key) : "",
      )
      .filter(Boolean);
  }
  if (out && typeof out === "object") {
    return Object.keys(out as Record<string, unknown>);
  }
  if (node.type === "human") {
    const form = (node as { form?: Record<string, unknown> }).form;
    if (!form) return [];
    if (Array.isArray(form.questions)) {
      return (form.questions as Array<{ id?: string }>)
        .map((q) => (typeof q?.id === "string" ? q.id : ""))
        .filter(Boolean);
    }
    return Object.keys(form).filter((k) => k !== "questions" && k !== "budgetGate");
  }
  return [];
}

/** Edge inspector: from/to reconnection + `when` JSONLogic condition. */
export function EdgePropertyPanel({
  edgeIndex,
  definition,
  onChange,
  onDelete,
}: {
  edgeIndex: number;
  definition: WorkflowDefinition;
  onChange: (def: WorkflowDefinition) => void;
  onDelete?: (def: WorkflowDefinition) => void;
}) {
  const edge = useMemo(() => definition.edges[edgeIndex], [definition, edgeIndex]);
  const [when, setWhen] = useState<string>(edge?.when ? JSON.stringify(edge.when, null, 2) : "");
  const [combine, setCombine] = useState<"and" | "or">(() => parseWhenToRows(edge?.when).combine);
  const [conditions, setConditions] = useState<CondRow[]>(() => parseWhenToRows(edge?.when).rows);

  useEffect(() => {
    setWhen(edge?.when ? JSON.stringify(edge.when, null, 2) : "");
    const parsed = parseWhenToRows(edge?.when);
    setCombine(parsed.combine);
    setConditions(parsed.rows);
  }, [edge]);

  const { primaryVars, otherVars } = useMemo(() => {
    const primary: string[] = [];
    const others: string[] = [];
    if (!edge) return { primaryVars: primary, otherVars: others };
    for (const n of definition.nodes) {
      if (n.type === "start") {
        for (const f of definition.input ?? []) {
          others.push(`input.${f.key}`);
        }
        continue;
      }
      if (n.type === "end") continue;
      const keys = nodeOutputKeys(n).map((k) => `${n.id}.output.${k}`);
      if (n.id === edge.from) primary.push(...keys);
      else others.push(...keys);
    }
    return { primaryVars: primary, otherVars: others };
  }, [definition.nodes, definition.input, edge]);

  const allVarOptions = useMemo(() => [...primaryVars, ...otherVars], [primaryVars, otherVars]);

  if (!edge) return null;

  const nodeOptions = definition.nodes
    .filter((n) => n.type !== "start")
    .map((n) => ({ value: n.id, label: n.id }));

  function insertVarChip(path: string) {
    const emptyIdx = conditions.findIndex((c) => !c.left.trim());
    if (emptyIdx >= 0) {
      const next = [...conditions];
      next[emptyIdx] = { ...next[emptyIdx]!, left: path };
      setConditions(next);
    } else {
      setConditions([...conditions, { op: "==", left: path, right: "" }]);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-auto p-4 text-(--ink)">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="truncate font-mono text-sm font-semibold text-(--info)">
          {edge.from} → {edge.to}
        </h3>
        <Button
          variant="ghost"
          size="xs"
          className="shrink-0 text-(--err) hover:text-(--err)"
          onClick={() => onDelete?.(deleteEdge(definition, edgeIndex))}
        >
          {t("Delete edge")}
        </Button>
      </div>

      <div className="space-y-1">
        <Label className="text-xs text-(--mute)">from</Label>
        <Select
          value={edge.from}
          onValueChange={(v) => onChange(updateEdge(definition, edgeIndex, { from: v }))}
        >
          <SelectTrigger className="h-8 border-(--hairline) bg-(--canvas) font-mono text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {definition.nodes.map((n) => (
              <SelectItem key={n.id} value={n.id}>
                {n.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="mt-3 space-y-1">
        <Label className="text-xs text-(--mute)">to</Label>
        <Select
          value={edge.to}
          onValueChange={(v) => onChange(updateEdge(definition, edgeIndex, { to: v }))}
        >
          <SelectTrigger className="h-8 border-(--hairline) bg-(--canvas) font-mono text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {nodeOptions.map((n) => (
              <SelectItem key={n.value} value={n.value}>
                {n.value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="mt-3 flex-1 space-y-2 overflow-auto">
        <Label className="text-xs text-(--mute)">
          {t("when (condition, empty = unconditional)")}
        </Label>

        {allVarOptions.length > 0 && (
          <div className="space-y-1 rounded-md border border-(--hairline) bg-(--canvas)/30 p-2">
            <div className="text-[10px] text-(--mute)">
              {t("Click a variable to add a condition (qualified paths required)")}
            </div>
            <div className="flex flex-wrap gap-1">
              {primaryVars.map((v) => (
                <Button
                  key={v}
                  type="button"
                  size="xs"
                  variant="secondary"
                  className="h-6 px-1.5 font-mono text-[10px] text-(--info)"
                  onClick={() => insertVarChip(v)}
                >
                  {v}
                </Button>
              ))}
              {otherVars.map((v) => (
                <Button
                  key={v}
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-6 border border-(--hairline) px-1.5 font-mono text-[10px] text-(--mute)"
                  onClick={() => insertVarChip(v)}
                >
                  {v}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2 rounded-md border border-(--hairline) bg-(--canvas)/50 p-2">
          <div className="flex items-center gap-1">
            <span className="text-xs text-(--mute)">{t("When")}</span>
            <Select value={combine} onValueChange={(v) => setCombine((v ?? "and") as "and" | "or")}>
              <SelectTrigger className="h-7 w-16 border-(--hairline) bg-(--canvas) text-[10px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="and">and</SelectItem>
                <SelectItem value="or">or</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-xs text-(--mute)">{t("satisfied")}</span>
          </div>
          {conditions.map((c, i) => (
            <div key={i} className="space-y-1 rounded-md border border-(--hairline) p-2">
              <Select
                value={c.op}
                onValueChange={(v) => {
                  const next = [...conditions];
                  next[i] = { ...c, op: (v ?? "==") as typeof c.op };
                  setConditions(next);
                }}
              >
                <SelectTrigger className="h-7 w-full border-(--hairline) bg-(--canvas) font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="==">==</SelectItem>
                  <SelectItem value="!=">!=</SelectItem>
                  <SelectItem value=">">&gt;</SelectItem>
                  <SelectItem value="<">&lt;</SelectItem>
                  <SelectItem value="exists">exists</SelectItem>
                </SelectContent>
              </Select>
              {allVarOptions.length > 0 && (
                <Select
                  value={allVarOptions.includes(c.left) ? c.left : ""}
                  onValueChange={(v) => {
                    const next = [...conditions];
                    next[i] = { ...c, left: v ?? "" };
                    setConditions(next);
                  }}
                >
                  <SelectTrigger className="h-7 w-full border-(--hairline) bg-(--canvas) font-mono text-xs">
                    <SelectValue placeholder={t("Output variable")} />
                  </SelectTrigger>
                  <SelectContent>
                    {allVarOptions.map((path) => (
                      <SelectItem key={path} value={path}>
                        {path}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Input
                className="h-7 border-(--hairline) bg-(--canvas) font-mono text-xs"
                placeholder={`${edge.from}.output.verdict`}
                value={c.left}
                onChange={(e) => {
                  const next = [...conditions];
                  next[i] = { ...c, left: e.target.value };
                  setConditions(next);
                }}
              />
              {c.op !== "exists" && (
                <Input
                  className="h-7 border-(--hairline) bg-(--canvas) font-mono text-xs"
                  placeholder={t("Constant value")}
                  value={c.right}
                  onChange={(e) => {
                    const next = [...conditions];
                    next[i] = { ...c, right: e.target.value };
                    setConditions(next);
                  }}
                />
              )}
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="xs"
                  className="shrink-0 text-(--err) hover:text-(--err)"
                  onClick={() => setConditions(conditions.filter((_, j) => j !== i))}
                >
                  {t("Delete condition")}
                </Button>
              </div>
            </div>
          ))}
          <Button
            className="w-full"
            variant="outline"
            size="sm"
            onClick={() =>
              setConditions([...conditions, { op: "==", left: primaryVars[0] ?? "", right: "" }])
            }
          >
            + {t("Add condition")}
          </Button>
          <Button
            className="w-full"
            onClick={() => {
              const conds = conditions.filter((c) => c.left.trim());
              if (conds.length === 0) {
                onChange(updateEdge(definition, edgeIndex, { when: undefined }));
                return;
              }
              const rules = conds.map(
                (c): JsonLogicRule =>
                  c.op === "exists"
                    ? ({ [c.op]: [{ var: c.left.trim() }] } as JsonLogicRule)
                    : ({
                        [c.op]: [
                          { var: c.left.trim() },
                          c.right.trim() === "true"
                            ? true
                            : c.right.trim() === "false"
                              ? false
                              : c.right,
                        ],
                      } as JsonLogicRule),
              );
              onChange(
                updateEdge(definition, edgeIndex, {
                  when: rules.length === 1 ? rules[0] : ({ [combine]: rules } as JsonLogicRule),
                }),
              );
            }}
          >
            {t("Apply condition")}
          </Button>
        </div>
        <Label className="mt-2 text-xs text-(--mute)">{t("Or edit JSONLogic directly")}</Label>
        <Textarea
          className="min-h-24 border-(--hairline) bg-(--canvas) font-mono text-xs"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          placeholder={`{ "==": [ { "var": "${edge.from}.output.verdict" }, "approve" ] }`}
        />
        <Button
          className="mt-1 w-full"
          onClick={() => {
            try {
              const parsed: JsonLogicRule | undefined = when.trim()
                ? (JSON.parse(when) as JsonLogicRule)
                : undefined;
              onChange(updateEdge(definition, edgeIndex, { when: parsed }));
            } catch {
              toast.error(t("Invalid JSONLogic format"));
            }
          }}
        >
          {t("Apply JSONLogic")}
        </Button>
      </div>
    </div>
  );
}

function deleteEdge(def: WorkflowDefinition, edgeIndex: number): WorkflowDefinition {
  return { ...def, edges: def.edges.filter((_, i) => i !== edgeIndex) };
}
