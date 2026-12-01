"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { AddLarkChannelSheet } from "@/components/channels/AddLarkChannelSheet";
import {
  type ChannelConfig,
  type ChannelSurface,
  channelActions,
  configurationLook,
  connectionLook,
  hasApp,
  runningLook,
} from "@/components/channels/channel-facts";
import { fmtAgo } from "@/components/ops/format";
import { Note, PanelCell, PanelRow, PanelTable, StatusBadge } from "@/components/ops/kit";
import { Page, PageBody, PageHeader } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { RoleAvatar } from "@/components/ui/role-avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAgentList } from "@/features/agents/hooks";
import { useUpdateAgent } from "@/features/agents/mutations";
import { useLarkSetup } from "@/features/lark/mutations";
import {
  boundChatsFromSurfaces,
  larkSurfaceQuery,
  patchGroupReplyMode,
} from "@/features/lark/queries";
import { surfacesQuery } from "@/features/ops/queries";
import type { AgentRow } from "@/lib/api";
import { t } from "@/lib/i18n";

/** The configuration and the process word, both read from the agent row. */
function configOf(agent: AgentRow): ChannelConfig {
  const lark = agent.lark;
  return {
    enabled: lark?.enabled === true,
    appId: lark?.appId ?? null,
    profileRef: lark?.profileRef ?? null,
    status: lark?.status ?? "not_configured",
  };
}

/** When the surface last answered. Never connected is a fact, not an error. */
function lastSeenLine(surface: ChannelSurface | null, now: number): string {
  const at = surface?.health.lastSeenAt ?? null;
  if (at === null) return t("Never connected");
  return `${t("Last seen")} ${fmtAgo(at, now)}`;
}

/** One PA and its Lark bot. A bot belongs to its PA; this page states four
 *  facts about it and offers the two switch positions and the setup. The
 *  configuration itself lives on the agent's Lark tab — there is one wizard
 *  and one state machine, not a second one here. */
function ChannelRow({
  agent,
  surface,
  now,
}: {
  agent: AgentRow;
  surface: ChannelSurface | null;
  now: number;
}) {
  const router = useRouter();
  const update = useUpdateAgent(agent.id);
  const setup = useLarkSetup(agent.id);
  const config = configOf(agent);
  const actions = channelActions(config, surface);
  const pending = update.isPending || setup.isPending;
  const larkTab = `/team/${agent.id}?tab=lark`;

  function report(error: unknown) {
    toast.error(t("The request was refused"), {
      description: error instanceof Error ? error.message : String(error),
    });
  }
  function enable() {
    update.mutate({ lark: { enabled: true } }, { onError: report });
  }
  function disable() {
    update.mutate({ lark: { enabled: false } }, { onError: report });
  }
  function startSetup() {
    // The wizard (the QR code, the wait for the authorization) is the agent's
    // Lark tab; starting the session here and opening that tab keeps one wizard.
    setup.mutate(
      {},
      {
        onSuccess: () => router.push(larkTab),
        onError: report,
      },
    );
  }

  return (
    <PanelRow>
      <PanelCell label={t("Channel")}>
        <Link
          href={larkTab}
          className="flex items-center gap-2 text-(--ink) transition-colors hover:text-(--primary)"
        >
          <RoleAvatar kind="pa" name={agent.name} size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-xs font-[550]">
              {agent.lark?.botDisplayName ?? agent.name}
            </span>
            <span className="block truncate text-[10px] text-(--faint)">{agent.name}</span>
          </span>
        </Link>
      </PanelCell>
      <PanelCell label={t("Configuration")}>
        <StatusBadge look={configurationLook(config)} />
        <Note className="mt-1">{hasApp(config) ? t("App set") : t("No app")}</Note>
      </PanelCell>
      <PanelCell label={t("Deployment")}>
        <span className="text-(--mute)">{t("Not provided")}</span>
      </PanelCell>
      <PanelCell label={t("Process")}>
        <StatusBadge look={runningLook(config.status)} />
      </PanelCell>
      <PanelCell label={t("Connection")}>
        <StatusBadge look={connectionLook(surface)} />
        <Note className="mt-1">{lastSeenLine(surface, now)}</Note>
      </PanelCell>
      <PanelCell label={t("Last error")} className="md:max-w-64">
        <span className="text-(--mute)">{surface?.health.lastError ?? "—"}</span>
      </PanelCell>
      <PanelCell label={t("Actions")}>
        <div className="flex flex-wrap gap-1.5">
          {actions.canSetUp && (
            <Button size="sm" disabled={pending} onClick={startSetup}>
              {t("Set up")}
            </Button>
          )}
          {actions.canEnable && (
            <Button size="sm" variant="outline" disabled={pending} onClick={enable}>
              {t("Enable")}
            </Button>
          )}
          {actions.canDisable && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={disable}>
              {t("Disable")}
            </Button>
          )}
          <Link href={larkTab} className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t("Configure")}
          </Link>
        </div>
      </PanelCell>
    </PanelRow>
  );
}

type GroupChatEntry = {
  agent: AgentRow;
  chatId: string;
  chatName: string | null;
  chatMode: string | null;
  conversations: number;
  replyMode: "direct" | "thread";
};

function GroupReplyRow({ entry }: { entry: GroupChatEntry }) {
  const update = useUpdateAgent(entry.agent.id);
  const isTopicChat = entry.chatMode === "topic";
  const displayName = entry.chatName ?? entry.chatId;

  function onReplyModeChange(next: string | null) {
    if (next !== "direct" && next !== "thread") return;
    if (next === entry.replyMode) return;
    const groups = patchGroupReplyMode(entry.agent.lark?.groups, entry.chatId, next);
    update.mutate(
      { lark: { groups } },
      {
        onSuccess: () => {
          toast.success(t("Reply mode updated for {name}", { name: displayName }));
        },
        onError: (error) => {
          toast.error(t("The request was refused"), {
            description: error instanceof Error ? error.message : String(error),
          });
        },
      },
    );
  }

  return (
    <PanelRow>
      <PanelCell label={t("Group chat")}>
        <div className="min-w-0">
          <div className="truncate text-xs font-[550] text-(--ink)">{displayName}</div>
          <code className="block truncate text-[10px] text-(--faint)">{entry.chatId}</code>
        </div>
      </PanelCell>
      <PanelCell label={t("Channel")}>
        <span className="text-xs text-(--mute)">
          {entry.agent.lark?.botDisplayName ?? entry.agent.name}
        </span>
      </PanelCell>
      <PanelCell label={t("Chat type")}>
        <Badge variant="secondary">{isTopicChat ? t("Topic group") : t("Standard group")}</Badge>
      </PanelCell>
      <PanelCell label={t("Bound sessions")}>
        <span className="text-xs text-(--mute)">
          {t("{n} session(s)", { n: entry.conversations })}
        </span>
      </PanelCell>
      <PanelCell label={t("Reply mode")}>
        {isTopicChat ? (
          <Badge variant="secondary">{t("Fixed to thread mode (Feishu topic group)")}</Badge>
        ) : (
          <Select
            value={entry.replyMode}
            disabled={update.isPending}
            items={[
              { value: "direct", label: t("Direct card (1 chat = 1 session)") },
              { value: "thread", label: t("In thread (1 thread = 1 session)") },
            ]}
            onValueChange={onReplyModeChange}
          >
            <SelectTrigger className="w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="direct">{t("Direct card (1 chat = 1 session)")}</SelectItem>
              <SelectItem value="thread">{t("In thread (1 thread = 1 session)")}</SelectItem>
            </SelectContent>
          </Select>
        )}
      </PanelCell>
    </PanelRow>
  );
}

/** Channels: every PA's Lark bot as one row. Configuration, deployment, the
 *  running process and the connection are four facts from four sources; the
 *  product reports no deployment state, so that column says so. */
export default function ChannelsPage() {
  const [addOpen, setAddOpen] = useState(false);
  const agentsQuery = useAgentList();
  const agents = (agentsQuery.data ?? []).filter((a) => a.role !== "worker" && !a.archivedAt);
  const surfaces = useQueries({ queries: agents.map((a) => larkSurfaceQuery(a.id)) });
  const opsSurfacesQuery = useQuery(surfacesQuery());
  const now = Date.now();

  const boundChats = boundChatsFromSurfaces(opsSurfacesQuery.data);
  const groupEntries: GroupChatEntry[] = [];
  for (const agent of agents) {
    const agentBoundGroups = boundChats.filter(
      (chat) => chat.agentId === agent.id && chat.chatType !== "p2p" && chat.chatMode !== "p2p",
    );
    const configuredGroups = agent.lark?.groups ?? [];
    const seenIds = new Set<string>();
    const allChatIds = [
      ...agentBoundGroups.map((c) => c.chatId),
      ...configuredGroups.map((g) => g.chatId),
    ];
    for (const chatId of allChatIds) {
      if (seenIds.has(chatId)) continue;
      seenIds.add(chatId);
      const live = agentBoundGroups.find((c) => c.chatId === chatId);
      const cfg = configuredGroups.find((g) => g.chatId === chatId);
      const effectiveReplyMode = cfg?.replyMode ?? agent.lark?.replyMode ?? "direct";
      groupEntries.push({
        agent,
        chatId,
        chatName: live?.chatName ?? null,
        chatMode: live?.chatMode ?? null,
        conversations: live?.conversations ?? 0,
        replyMode: effectiveReplyMode,
      });
    }
  }

  let body: ReactNode;
  if (agentsQuery.isPending) {
    body = <p className="py-8 text-sm text-(--mute)">{t("Loading…")}</p>;
  } else if (agentsQuery.isError) {
    body = (
      <div className="flex items-center gap-3 py-8 text-sm text-(--err)">
        <span>{t("Could not load the team.")}</span>
        <Button size="sm" variant="outline" onClick={() => agentsQuery.refetch()}>
          {t("Retry")}
        </Button>
      </div>
    );
  } else if (agents.length === 0) {
    body = (
      <div className="py-8">
        <p className="text-sm text-(--ink)">{t("No personal agent yet.")}</p>
        <Note className="mt-1">
          <Link href="/team" className="text-(--primary) hover:underline">
            {t("Open the team page")}
          </Link>
        </Note>
      </div>
    );
  } else {
    body = (
      <PanelTable
        label={t("Channels")}
        columns={[
          t("Channel"),
          t("Configuration"),
          t("Deployment"),
          t("Process"),
          t("Connection"),
          t("Last error"),
          t("Actions"),
        ]}
      >
        {agents.map((agent, index) => (
          <ChannelRow
            key={agent.id}
            agent={agent}
            surface={surfaces[index]?.data ?? null}
            now={now}
          />
        ))}
      </PanelTable>
    );
  }

  return (
    <Page>
      <PageHeader
        breadcrumb={[{ label: "System" }, { label: "Channels" }]}
        title={t("Channels")}
        subtitle={t("One row per PA and its Lark bot.")}
        actions={
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-3.5" />
            {t("Add Lark bot")}
          </Button>
        }
      />
      <PageBody>
        <p className="mb-4 max-w-3xl text-xs/relaxed  text-(--mute)">
          {t(
            "Configuration, deployment, the running process and the connection are four separate facts. None is read off another: an enabled switch does not mean the bot is up.",
          )}
        </p>
        {body}
        {agents.length > 0 && (
          <section className="mt-8 space-y-3">
            <div>
              <h2 className="text-sm font-[550] text-(--ink)">{t("Group reply mode")}</h2>
              <p className="mt-1 max-w-3xl text-xs/relaxed text-(--mute)">
                {t(
                  "Configure per-group reply mode directly. Standard groups default to direct cards (1 chat = 1 conversation); switch any group to thread mode if you want each message to start a separate topic conversation. Native Feishu topic chats always reply in threads.",
                )}
              </p>
            </div>
            {groupEntries.length === 0 ? (
              <p className="rounded-lg border border-(--hairline) px-4 py-5 text-xs text-(--mute)">
                {t(
                  "No Lark group chats bound yet. Add the bot to a group or send /bind in a group to manage its reply mode here.",
                )}
              </p>
            ) : (
              <PanelTable
                label={t("Group reply mode")}
                columns={[
                  t("Group chat"),
                  t("Channel"),
                  t("Chat type"),
                  t("Bound sessions"),
                  t("Reply mode"),
                ]}
              >
                {groupEntries.map((entry) => (
                  <GroupReplyRow key={`${entry.agent.id}:${entry.chatId}`} entry={entry} />
                ))}
              </PanelTable>
            )}
          </section>
        )}
      </PageBody>
      <AddLarkChannelSheet open={addOpen} onClose={() => setAddOpen(false)} agents={agents} />
    </Page>
  );
}
