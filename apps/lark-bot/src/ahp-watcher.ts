/** Watches one conversation over AHP and delivers what it says to Lark (ADR 0040).
 *
 *  The ticket gates the upgrade, the shared transport carries frames, and the official client
 *  brings the protocol: initialize hands back the chat snapshot and the subscription hands back
 *  the action stream, which the upstream chat reducer applies. The delivery table makes replaying
 *  that stream safe, so a reconnect only has to re-subscribe - there is no cursor to keep.
 *
 *  The client and the ticket fetch are injectable so the wiring can be tested without a socket.
 *  Upstream's `MultiHostClient` (its reconnect supervisor) is the next step; this loop is the
 *  same shape the SSE watcher used. */

import { type AhpClientLike, chatUri, createWebSocketTransport } from "@chengchenccc/ahp-client";
import {
  type ChatAction,
  type ChatState,
  chatReducer,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "@microsoft/agent-host-protocol";
import { AhpClient, type AhpTransport } from "@microsoft/agent-host-protocol/client";
import {
  type AhpDeliveryDeps,
  deliverChatState,
  markSettledTurnsDelivered,
} from "./ahp-delivery.js";

export interface AhpWatcherDeps extends AhpDeliveryDeps {
  readonly backendUrl: string;
  readonly backendAuthToken: string | null;
  readonly transportFactory?: (url: string) => AhpTransport;
  readonly clientFactory?: (transport: AhpTransport) => AhpClientLike;
  readonly fetchTicket?: (
    url: string,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ) => Promise<{ ticket: string; wsBase: string }>;
  readonly reconnectDelayMs?: number;
  /** When true, mark pre-existing settled turns on the initial snapshot as
   *  already delivered before running `deliverChatState` (anti-flood for `/bind`). */
  readonly skipInitialHistory?: boolean;
  /** Called once when the backend reports the conversation no longer exists
   *  (JSON-RPC -32008) and the watcher terminates permanently instead of
   *  spinning in the reconnect loop. */
  readonly onGone?: () => void;
}

export interface WatcherHandle {
  readonly conversationId: string;
  close: () => void;
}

const TICKET_TIMEOUT_MS = 10_000;
const AHP_RESOURCE_NOT_FOUND = -32008;

function isResourceGoneError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    Reflect.get(err, "code") === AHP_RESOURCE_NOT_FOUND
  );
}

export function watchConversationOverAhp(
  conversationId: string,
  larkChatId: string,
  deps: AhpWatcherDeps,
): WatcherHandle {
  const uri = chatUri(conversationId);
  const target = { conversationId, larkChatId };
  let closed = false;
  let skippedInitial = false;
  let active: AhpClientLike | undefined;
  const closeController = new AbortController();

  const runOnce = async (): Promise<void> => {
    const request = deps.fetchTicket ?? defaultFetchTicket;
    const headers: Record<string, string> = {};
    if (deps.backendAuthToken) headers["x-auth-token"] = deps.backendAuthToken;
    const { ticket, wsBase } = await request(
      `${deps.backendUrl}/api/ahp/ws-ticket`,
      headers,
      closeController.signal,
    );
    if (closed) return;

    const transport = (deps.transportFactory ?? createWebSocketTransport)(
      `${wsBase}/ws/ahp?ticket=${encodeURIComponent(ticket)}`,
    );
    const client = (deps.clientFactory ?? ((t: AhpTransport) => new AhpClient(t)))(transport);
    active = client;
    try {
      client.connect();
      // Attach subscription queue BEFORE initialize() so live actions arriving
      // during initialize or the initial deliverChatState() are buffered rather
      // than silently dropped by fanOut().
      const subscription = client.attachSubscription(uri);

      const init = await client.initialize({
        clientId: `lark:${larkChatId}`,
        protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
        initialSubscriptions: [uri],
      });
      if (closed) return;
      let state = init.snapshots.find((snapshot) => snapshot.resource === uri)?.state as
        | ChatState
        | undefined;
      if (state) {
        if (deps.skipInitialHistory && !skippedInitial) {
          markSettledTurnsDelivered(state, target, deps.db);
          skippedInitial = true;
        }
        await deliverChatState(state, target, deps);
      } else {
        console.error(`[ahp-watcher] no snapshot for ${uri}; waiting for actions`);
      }

      for await (const event of subscription) {
        if (closed) break;
        if (event.type !== "action") continue;
        const envelope = event.params;
        if (envelope.channel !== uri) continue;
        if (!state) {
          console.error(`[ahp-watcher] action without a snapshot for ${uri}; skipping`);
          continue;
        }
        // The action union is protocol-wide; a chat channel only ever carries chat actions.
        if (!envelope.action.type.startsWith("chat/")) continue;
        state = chatReducer(state, envelope.action as ChatAction);
        await deliverChatState(state, target, deps);
        // The same DB-only gap the web surface closes (#52): the card's plan strip reads
        // `state._meta.todos`, which only a snapshot can set, so a completed tool re-reads the
        // channel instead of leaving the card on its first snapshot forever.
        //
        // A turn's parts are no-ops in a state that never saw its turnStarted (the protocol
        // addresses every part by the active turn), so the same re-read also covers a watcher
        // whose local state lost the turn: live turns live on `state.activeTurn`, completed
        // turns live on `state.turns`.
        const addressed = envelope.action;
        const addressedTurn =
          "turnId" in addressed && typeof addressed.turnId === "string"
            ? addressed.turnId
            : undefined;
        const carriesTurn = (candidate: ChatState): boolean =>
          typeof addressedTurn !== "string" ||
          candidate.activeTurn?.id === addressedTurn ||
          candidate.turns.some((turn) => turn.id === addressedTurn);
        const resyncForMissingTurn =
          envelope.action.type !== "chat/toolCallComplete" && !carriesTurn(state);
        if (envelope.action.type === "chat/toolCallComplete" || resyncForMissingTurn) {
          const reply = await client.subscribe(uri);
          try {
            const fresh = reply.result?.snapshot?.state as ChatState | undefined;
            if (fresh && (!resyncForMissingTurn || carriesTurn(fresh))) {
              state = fresh;
              await deliverChatState(state, target, deps);
            }
          } finally {
            await reply.subscription.close();
          }
        }
      }
    } finally {
      await client.shutdown().catch(() => undefined);
      if (active === client) active = undefined;
    }
  };

  void (async () => {
    while (!closed) {
      try {
        await runOnce();
      } catch (err) {
        if (isResourceGoneError(err)) {
          closed = true;
          console.warn(
            `[ahp-watcher] ${conversationId}: conversation no longer exists (${AHP_RESOURCE_NOT_FOUND}); stopping watcher`,
          );
          deps.onGone?.();
          break;
        }
        if (!closed) console.error(`[ahp-watcher] ${conversationId}:`, err);
      }
      if (closed) break;
      await Bun.sleep(deps.reconnectDelayMs ?? 1000);
    }
  })();

  return {
    conversationId,
    close: () => {
      closed = true;
      closeController.abort();
      void active?.shutdown().catch(() => undefined);
    },
  };
}

async function defaultFetchTicket(
  url: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ ticket: string; wsBase: string }> {
  const timeout = AbortSignal.timeout(TICKET_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await fetch(url, { method: "POST", headers, signal: combined });
  if (!res.ok) throw new Error(`ticket request failed: ${res.status}`);
  const body: unknown = await res.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !("ticket" in body) ||
    !("wsBase" in body) ||
    typeof body.ticket !== "string" ||
    typeof body.wsBase !== "string"
  ) {
    throw new Error("ticket response is not a {ticket, wsBase} body");
  }
  return { ticket: body.ticket, wsBase: body.wsBase };
}
