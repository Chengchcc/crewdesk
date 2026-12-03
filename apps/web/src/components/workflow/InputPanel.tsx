"use client";

import type {
  InputHint,
  WorkflowConcurrencyPolicy,
  WorkflowDefinition,
  WorkflowSessionMode,
} from "@chengchenccc/workflow";
import { useMemo, useState } from "react";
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
import { useAllConversations } from "@/features/conversations/hooks";
import { t as translate } from "@/lib/i18n";

const TYPES = ["string", "number", "boolean", "artifact"] as const;
const DEFAULT_SENTINEL = "__default__";
const NONE_SENTINEL = "__none__";

export function InputPanel({
  definition,
  onChange,
}: {
  definition: WorkflowDefinition;
  onChange: (def: WorkflowDefinition) => void;
}) {
  const [key, setKey] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]>("string");
  const { data: conversations } = useAllConversations();
  const input = definition.input ?? [];

  const rootConversations = useMemo(() => {
    const rows = (conversations ?? []).filter(
      (c) => !c.parentConversationId && c.origin !== "workflow",
    );
    const currentId = definition.notifyConversationId;
    if (currentId && !rows.some((c) => c.conversationId === currentId)) {
      return [
        {
          conversationId: currentId,
          title: currentId,
          agentId: "",
        },
        ...rows,
      ];
    }
    return rows;
  }, [conversations, definition.notifyConversationId]);

  function setInput(next: InputHint) {
    onChange({ ...definition, input: next.length > 0 ? next : undefined });
  }

  function add() {
    const k = key.trim();
    if (!k) return;
    setInput([...input, { key: k, type }]);
    setKey("");
  }

  function remove(i: number) {
    setInput(input.filter((_, idx) => idx !== i));
  }

  const sessionModeValue = definition.sessionMode ?? "per_execution";
  const sessionModeLabel =
    sessionModeValue === "shared"
      ? translate("Shared (reuse room per node across runs)")
      : translate("Per execution (fresh room each run)");

  const notifyValue = definition.notifyConversationId ?? NONE_SENTINEL;
  const notifyConv = rootConversations.find((c) => c.conversationId === notifyValue);
  const notifyLabel =
    notifyValue === NONE_SENTINEL
      ? translate("Auto (use triggering conversation)")
      : notifyConv?.title
        ? `${notifyConv.title} (${notifyConv.conversationId.slice(0, 8)})`
        : notifyValue.slice(0, 16);

  const concurrencyValue = definition.concurrencyPolicy ?? DEFAULT_SENTINEL;
  const concurrencyLabel =
    concurrencyValue === "per_requirement"
      ? translate("Per requirement (serialize same requirement)")
      : concurrencyValue === "forbid"
        ? translate("Forbid concurrent runs")
        : concurrencyValue === "allow"
          ? translate("Allow concurrent runs")
          : translate("Default (per requirement / forbid on cron)");

  return (
    <div className="space-y-4 p-3">
      {/* Workflow-level orchestration settings (ADR 0084 / ADR 0086) */}
      <div className="space-y-3 rounded-md border border-(--hairline) bg-(--canvas)/40 p-2.5">
        <div className="text-[11px] font-semibold text-(--ink)">
          {translate("Execution & session settings")}
        </div>

        <div className="space-y-1">
          <Label className="text-xs text-(--mute)">
            {translate("Session mode")}{" "}
            <span className="ml-1 font-mono text-[10px] text-(--faint)">sessionMode</span>
          </Label>
          <Select
            value={sessionModeValue}
            onValueChange={(v) => {
              const next = (v ?? "per_execution") as WorkflowSessionMode;
              onChange({
                ...definition,
                sessionMode: next === "per_execution" ? undefined : next,
              });
            }}
          >
            <SelectTrigger className="h-8 w-full border-(--hairline) bg-(--canvas) text-xs">
              <SelectValue render={() => sessionModeLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="per_execution">
                {translate("Per execution (fresh room each run)")}
              </SelectItem>
              <SelectItem value="shared">
                {translate("Shared (reuse room per node across runs)")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs text-(--mute)">
            {translate("Host / notify conversation")}{" "}
            <span className="ml-1 font-mono text-[10px] text-(--faint)">notifyConversationId</span>
          </Label>
          <Select
            value={notifyValue}
            onValueChange={(v) => {
              const next = !v || v === NONE_SENTINEL ? undefined : v;
              onChange({ ...definition, notifyConversationId: next });
            }}
          >
            <SelectTrigger className="h-8 w-full border-(--hairline) bg-(--canvas) text-xs">
              <SelectValue render={() => notifyLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_SENTINEL}>
                {translate("Auto (use triggering conversation)")}
              </SelectItem>
              {rootConversations.map((c) => (
                <SelectItem key={c.conversationId} value={c.conversationId}>
                  {c.title
                    ? `${c.title} (${c.conversationId.slice(0, 8)})`
                    : c.conversationId.slice(0, 16)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs text-(--mute)">
            {translate("Concurrency policy")}{" "}
            <span className="ml-1 font-mono text-[10px] text-(--faint)">concurrencyPolicy</span>
          </Label>
          <Select
            value={concurrencyValue}
            onValueChange={(v) => {
              const next =
                !v || v === DEFAULT_SENTINEL ? undefined : (v as WorkflowConcurrencyPolicy);
              onChange({ ...definition, concurrencyPolicy: next });
            }}
          >
            <SelectTrigger className="h-8 w-full border-(--hairline) bg-(--canvas) text-xs">
              <SelectValue render={() => concurrencyLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_SENTINEL}>
                {translate("Default (per requirement / forbid on cron)")}
              </SelectItem>
              <SelectItem value="per_requirement">
                {translate("Per requirement (serialize same requirement)")}
              </SelectItem>
              <SelectItem value="forbid">{translate("Forbid concurrent runs")}</SelectItem>
              <SelectItem value="allow">{translate("Allow concurrent runs")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Input parameters */}
      <div className="space-y-1">
        <Label className="text-xs text-(--mute)">
          {translate("Workflow input parameters (fillable at run time)")}
        </Label>
        <div className="flex gap-1">
          <Input
            className="h-8 flex-1 border-(--hairline) bg-(--canvas) font-mono text-xs"
            placeholder={translate("Parameter name")}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
          />
          <Select value={type} onValueChange={(v) => setType((v ?? "string") as typeof type)}>
            <SelectTrigger className="h-8 w-32 border-(--hairline) bg-(--canvas) text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={add}>
            {translate("Add")}
          </Button>
        </div>
      </div>
      {input.length === 0 && (
        <p className="text-xs text-(--mute)">{translate("No input parameters.")}</p>
      )}
      {input.length > 0 && (
        <div className="space-y-1">
          {input.map((f, i) => (
            <div
              key={i}
              className="flex items-center gap-2 rounded-md border border-(--hairline) px-2 py-1.5 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-mono">{f.key}</span>
              <span className="text-(--mute)">{f.type}</span>
              <Button
                variant="ghost"
                size="xs"
                className="shrink-0 text-(--err) hover:text-(--err)"
                onClick={() => remove(i)}
              >
                {translate("Delete")}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
