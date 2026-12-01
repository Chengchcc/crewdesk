import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import { AGENT_DRAFT_ID } from "@chengchenccc/api-contract";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { ACP_AGENTS } from "../agent-run/acp/registry.js";
import type { RunTokenContext, RunTokenRegistry } from "../product-tools/run-token-registry.js";
import type { ProposalKind } from "../proposal/domain.js";

function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const host = hostHeader.trim().toLowerCase();
  return (
    /^127\.0\.0\.1(:\d+)?$/.test(host) ||
    /^localhost(:\d+)?$/.test(host) ||
    /^\[::1\](:\d+)?$/.test(host)
  );
}

function authorizeBearer(req: IncomingMessage, registry: RunTokenRegistry): RunTokenContext | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, value] = header.split(" ");
  if (scheme !== "Bearer" || value === undefined) return null;
  return registry.validate(value);
}

const FORBIDDEN_POLICY_PAIRS = [
  ["deny_write_paths", "denyWritePaths"],
  ["allow_write_paths", "allowWritePaths"],
  ["deny_commands", "denyCommands"],
] as const;

function readPolicyValue(
  obj: Record<string, unknown> | null,
  pair: readonly [string, string],
): unknown {
  if (!obj) return undefined;
  const runtime =
    typeof obj.runtime_config === "object" && obj.runtime_config !== null
      ? (obj.runtime_config as Record<string, unknown>)
      : null;
  for (const key of pair) {
    if (runtime !== null && key in runtime && runtime[key] !== undefined) return runtime[key];
    if (key in obj && obj[key] !== undefined) return obj[key];
  }
  return undefined;
}

/** Validate and sanitize agent-proposed config updates:
 *  - An agent must NEVER propose `yolo` permission mode.
 *  - An agent must NEVER modify security write/command policy boundaries.
 *  - When updating an existing agent, security policy fields echoed verbatim
 *    from `agent_read` (key already present in current config with identical
 *    value) are stripped so routine model/prompt/skill edits succeed without
 *    friction; any actual modification or any policy field absent from current
 *    config still throws. */
function sanitizeAndValidateAgentProposalConfig(
  proposed: Record<string, unknown>,
  currentConfig: Record<string, unknown> | null,
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = { ...proposed };
  const runtime =
    typeof proposed.runtime_config === "object" && proposed.runtime_config !== null
      ? { ...(proposed.runtime_config as Record<string, unknown>) }
      : null;
  if (runtime !== null) cleaned.runtime_config = runtime;

  const perm =
    cleaned.permissionMode ??
    cleaned.permission_mode ??
    runtime?.permission_mode ??
    runtime?.permissionMode;
  if (perm === "yolo") {
    throw new Error('permissionMode "yolo" is admin-only and cannot be proposed by an agent');
  }

  for (const pair of FORBIDDEN_POLICY_PAIRS) {
    const currentVal = readPolicyValue(currentConfig, pair);
    const currentNorm = currentVal === undefined ? null : JSON.stringify(currentVal);
    for (const key of pair) {
      if (key in cleaned) {
        const proposedNorm = JSON.stringify(cleaned[key]);
        if (currentNorm === null || proposedNorm !== currentNorm) {
          throw new Error(`security policy field "${key}" cannot be modified via agent_write`);
        }
        delete cleaned[key];
      }
      if (runtime !== null && key in runtime) {
        const proposedNorm = JSON.stringify(runtime[key]);
        if (currentNorm === null || proposedNorm !== currentNorm) {
          throw new Error(`security policy field "${key}" cannot be modified via agent_write`);
        }
        delete runtime[key];
      }
    }
  }
  return cleaned;
}

/** Agent-config MCP server: lets a chat agent read/write/create agents
 *  through ordinary MCP tools. This is how the agent edit page's chat
 *  proposes config changes — `agent_write` emits a "changed" SSE event with
 *  the proposed config; the left form adopts it as an unsaved edit and the
 *  user commits it with Save. The live agent.yml is never touched until the
 *  user saves (mirrors the workflow editor's propose→review→save cadence).
 *  `agent_create` is the exception: it CREATES for real, through the agent
 *  service, because a brand-new agent has no workspace, no row and no edit
 *  page for a proposal to land in.
 *
 *  Bound to 127.0.0.1; tools are narrow reads/writes scoped to one agent id. */

/** The create subset the MCP tool accepts. Deliberately smaller than the
 *  HTTP create body: no workspacePath/mcpServers/knowledgePacks (they need
 *  ids a model cannot validate) and no `id` (the service mints one, exactly
 *  like the HTTP route). */
export interface AgentProxyCreateInput {
  name: string;
  /** Which harness runs this agent (an ACP_AGENTS key). */
  harness: string;
  /** The model that harness runs; omitted = its own default. */
  model?: string;
  reasoningEffort?: "none" | "low" | "high" | "max";
  permissionMode?: "ask" | "auto" | "deny" | "yolo";
  description?: string;
  role?: "front" | "worker";
  soul?: string;
  skills?: Array<{ id: string; description?: string }>;
}

export interface AgentCreateBudget {
  readonly max: number;
  readonly windowMs: number;
}

/** A model in a loop can mint agents faster than a human can delete them.
 *  Five per ten minutes is far above any honest request and far below a
 *  runaway; the counter is per process (one backend = one counter). */
export const DEFAULT_AGENT_CREATE_BUDGET: AgentCreateBudget = { max: 5, windowMs: 10 * 60_000 };

/** Returns the "spend one create" guard: throws once the window is spent and
 *  refills when the window rolls over. */
export function createCreateBudget(
  budget: AgentCreateBudget = DEFAULT_AGENT_CREATE_BUDGET,
): () => void {
  let windowStart = Date.now();
  let used = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart >= budget.windowMs) {
      windowStart = now;
      used = 0;
    }
    if (used >= budget.max) {
      throw new Error(
        `agent create budget spent (${budget.max} per ${Math.round(budget.windowMs / 60_000)}min) — ask the user to create agents in the Team page`,
      );
    }
    used++;
  };
}

export interface AgentConfigMcpDeps {
  /** Read the current agent config (from the service cache) by id. */
  readonly readConfig: (agentId: string) => Promise<unknown>;
  /** Required: without it agent_write would report a proposal for an id that
   *  has no edit page to adopt it — a false success. */
  readonly agentExists: (agentId: string) => Promise<boolean>;
  /** Spend-guard for agent_create; throws when the budget is exhausted. */
  readonly reserveCreate: () => void;
  /** Record the same proposal where a page can read it later (ADR 0040): a proposal that arrives
   *  while the edit page is closed used to be lost, and the tool's own answer sends the user to
   *  that page. */
  readonly proposals?: {
    propose(
      kind: ProposalKind,
      targetId: string,
      payload: unknown,
      opts?: { conversationId?: string | null },
    ): unknown;
  };
}

export interface AgentConfigMcpServerOptions extends Omit<AgentConfigMcpDeps, "reserveCreate"> {
  readonly host?: string;
  /** 0 = ephemeral port. */
  readonly port?: number;
  /** Per-run bearer registry; when provided, every SSE and POST /messages call
   *  requires a live run token bound to the session. */
  readonly tokenRegistry?: RunTokenRegistry;
  /** Test seam; defaults to the process-wide create budget. */
  readonly reserveCreate?: () => void;
}

/** Trimmed non-empty string, or null. */
function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Narrow the model's agent_create arguments. Throws on anything unusable so
 *  the mistake comes back as a tool error instead of a half-created agent. */
export function readAgentCreateInput(args: Record<string, unknown>): AgentProxyCreateInput {
  const name = str(args.name);
  if (!name) throw new Error("name required");
  const harness = str(args.harness);
  if (!harness) {
    throw new Error(`harness required, one of ${Object.keys(ACP_AGENTS).join(", ")}`);
  }
  if (!(harness in ACP_AGENTS)) {
    throw new Error(`unknown harness ${harness}; one of ${Object.keys(ACP_AGENTS).join(", ")}`);
  }
  // The model is the harness's own business: omitted runs its default, and an
  // id it does not serve fails loudly at run time instead of being guessed here.
  const model = str(args.model);
  const EFFORTS = ["none", "low", "high", "max"] as const;
  const reasoningEffort = EFFORTS.find((e) => e === str(args.reasoningEffort));
  if (str(args.reasoningEffort) && !reasoningEffort) {
    throw new Error(`reasoningEffort must be one of ${EFFORTS.join(", ")}`);
  }
  // Admin-only: yolo is deliberately absent from the agent-facing path. It is
  // the one posture that lifts the gate entirely (the OS sandbox stays), so an
  // agent must not be able to hand itself - or a sibling it creates - an
  // ungated run. A human can still set it: the HTTP route, the zod config
  // parse, the DB column and the runtime all accept it.
  const MODES = ["ask", "auto", "deny"] as const;
  const permissionMode = MODES.find((m) => m === str(args.permissionMode));
  if (str(args.permissionMode) && !permissionMode) {
    throw new Error(`permissionMode must be one of ${MODES.join(", ")}`);
  }
  const description = str(args.description);
  const ROLES = ["front", "worker"] as const;
  const role = ROLES.find((r) => r === str(args.role));
  if (str(args.role) && !role) {
    throw new Error(`role must be one of ${ROLES.join(", ")}`);
  }
  const soul = str(args.soul);
  let skills: Array<{ id: string; description?: string }> | undefined;
  if (Array.isArray(args.skills)) {
    const parsed = args.skills
      .map((entry) => {
        if (typeof entry === "string" && entry.trim() !== "") return { id: entry.trim() };
        if (typeof entry === "object" && entry !== null) {
          const id = str((entry as { id?: unknown }).id);
          if (!id) return null;
          const desc = str((entry as { description?: unknown }).description);
          return desc ? { id, description: desc } : { id };
        }
        return null;
      })
      .filter((item): item is { id: string; description?: string } => item !== null);
    if (parsed.length > 0) skills = parsed;
  }
  return {
    name,
    harness,
    ...(model ? { model } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(permissionMode ? { permissionMode } : {}),
    ...(description ? { description } : {}),
    ...(role ? { role } : {}),
    ...(soul ? { soul } : {}),
    ...(skills ? { skills } : {}),
  };
}

/** One tool call, transport-free. Throws on a bad call — the MCP layer maps
 *  that to isError. Exported so the semantics stay testable without an SSE
 *  round trip. */
export async function callAgentConfigTool(
  deps: AgentConfigMcpDeps,
  name: string,
  args: Record<string, unknown>,
  conversationId?: string | null,
): Promise<string> {
  if (name === "agent_create") {
    const input = readAgentCreateInput(args);
    deps.reserveCreate();
    // The operator's decision (2026-11-24): an agent never creates a member.
    // It proposes one and a person approves it — directly from the inline
    // proposal card in this conversation or from /team/new/edit.
    const proposed = {
      name: input.name,
      harness: input.harness,
      ...(input.model ? { model: input.model } : {}),
      ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
      ...(input.description ? { description: input.description } : {}),
      ...(input.role ? { role: input.role } : {}),
      ...(input.soul ? { soul: input.soul } : {}),
      ...(input.skills ? { skills: input.skills } : {}),
    };
    deps.proposals?.propose(
      "agent_config",
      AGENT_DRAFT_ID,
      proposed,
      conversationId ? { conversationId } : undefined,
    );
    const id8 = randomUUID().slice(0, 8);
    return `proposed a new member "${input.name}" (${id8}) — NOT created: shown as an inline proposal card in this conversation for 1-click approval (or open /team/new/edit to customize before creating)`;
  }
  const agentId = typeof args.agentId === "string" ? args.agentId : "";
  if (!agentId) throw new Error("agentId required");
  if (name === "agent_read") {
    return JSON.stringify(await deps.readConfig(agentId), null, 2);
  }
  if (name === "agent_write") {
    if (typeof args.config !== "object" || args.config === null) {
      throw new Error("config (object) required");
    }
    // The create page binds its chat to AGENT_DRAFT_ID: no agent row exists
    // yet, only the form that adopts this proposal.
    const isDraft = agentId === AGENT_DRAFT_ID;
    // No agent row = no workspace, no run, and no edit page to adopt the
    // proposal: reporting success there is a lie the model would relay.
    if (!isDraft && !(await deps.agentExists(agentId))) {
      throw new Error(
        `unknown agent: ${agentId} — this tool proposes changes to an EXISTING agent; create it with agent_create or on the Team page first`,
      );
    }
    const existingRaw = isDraft ? null : await deps.readConfig(agentId).catch(() => null);
    const currentConfig =
      typeof existingRaw === "object" && existingRaw !== null
        ? (existingRaw as Record<string, unknown>)
        : null;
    const sanitizedConfig = sanitizeAndValidateAgentProposalConfig(
      args.config as Record<string, unknown>,
      currentConfig,
    );
    // NO file write. The proposed config is shown inline in this conversation
    // for 1-click approval and also loaded by the member edit/create page.
    deps.proposals?.propose(
      "agent_config",
      agentId,
      sanitizedConfig,
      conversationId ? { conversationId } : undefined,
    );
    const id8 = randomUUID().slice(0, 8);
    return isDraft
      ? `proposed a new-agent config (${id8}) — NOT created: shown as an inline proposal card in this conversation for 1-click approval (or open /team/new/edit to customize before creating)`
      : `proposed update for ${agentId} (${id8}) — NOT saved: shown as an inline proposal card in this conversation for 1-click approval (or open /team/${agentId}/edit to review and Save)`;
  }
  throw new Error(`unknown tool: ${name}`);
}

export interface AgentConfigMcpServer {
  /** SSE base URL (the entrypoint a child mounts as `sse:<url>`). */
  readonly url: string;
  close(): Promise<void>;
}

export async function createAgentConfigMcpServer(
  opts: AgentConfigMcpServerOptions,
): Promise<AgentConfigMcpServer> {
  const { readConfig, agentExists, proposals, tokenRegistry } = opts;
  const reserveCreate = opts.reserveCreate ?? createCreateBudget();
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;

  const makeServer = (conversationId: string | null): Server => {
    const s = new Server(
      { name: "agent-config", version: "1.0.0" },
      { capabilities: { tools: {} } },
    );
    s.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: "agent_create",
          description:
            'Propose a NEW member (a teammate): nothing is created yet. An inline proposal card appears directly in this conversation so the user can preview all fields (including description and SOUL.md) and approve with 1 click (or open /team/new/edit to customize). Pass a display name, the harness to run it on, and optionally model, role, description, skills, and soul. Say "proposed", never "created".',
          inputSchema: {
            type: "object",
            properties: {
              name: { type: "string", description: "Display name, e.g. Code Reviewer." },
              harness: {
                type: "string",
                enum: [...Object.keys(ACP_AGENTS)],
                description: "Which harness runs this agent; one adapter drives all of them.",
              },
              model: {
                type: "string",
                description:
                  "The model that harness runs, in that harness's own vocabulary; omit for its default.",
              },
              role: {
                type: "string",
                enum: ["worker", "front"],
                description: "Member role: worker (specialist) or front (front-desk PA).",
              },
              description: {
                type: "string",
                description: "Short capability summary shown on the team roster.",
              },
              soul: {
                type: "string",
                description: "Optional initial SOUL.md persona and guidelines for this member.",
              },
              skills: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    description: { type: "string" },
                  },
                  required: ["id"],
                },
                description: "Optional capability card skill tags.",
              },
              reasoningEffort: { type: "string", enum: ["none", "low", "high", "max"] },
              permissionMode: {
                type: "string",
                enum: ["ask", "auto", "deny"],
                description: "Tool-approval posture (default ask; auto = classifier-gated).",
              },
            },
            required: ["name", "harness"],
          },
        },
        {
          name: "agent_read",
          description:
            "Read an agent's current config by its id. Returns the agent config object (agent.yml shape).",
          inputSchema: {
            type: "object",
            properties: { agentId: { type: "string" } },
            required: ["agentId"],
          },
        },
        {
          name: "agent_write",
          description:
            'Propose a config update: for an EXISTING agent by its id, or for a new agent with agentId "new". Each call creates an independent inline proposal card in this conversation for 1-click approval (you may call agent_write with agentId "new" multiple times in the same turn to propose several new members at once; cards also load on /team/<id>/edit). Never writes agent.yml directly.',
          inputSchema: {
            type: "object",
            properties: {
              agentId: { type: "string" },
              config: { type: "object" },
            },
            required: ["agentId", "config"],
          },
        },
      ],
    }));

    s.setRequestHandler(CallToolRequestSchema, async (req) => {
      const args = (req.params.arguments ?? {}) as Record<string, unknown>;
      try {
        const text = await callAgentConfigTool(
          { readConfig, agentExists, reserveCreate, proposals },
          req.params.name,
          args,
          conversationId,
        );
        return { content: [{ type: "text", text }] };
      } catch (err) {
        return {
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
          isError: true,
        };
      }
    });
    return s;
  };

  const sessions = new Map<
    string,
    { transport: SSEServerTransport; server: Server; authenticatedRunId: string | null }
  >();
  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (!isLoopbackHostHeader(req.headers.host)) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "forbidden", message: "invalid Host header" }));
      return;
    }
    const caller = tokenRegistry ? authorizeBearer(req, tokenRegistry) : null;
    if (tokenRegistry && !caller) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "unauthorized", message: "missing or invalid token" }));
      return;
    }
    const url = req.url ?? "";
    if (req.method === "GET" && url === "/sse") {
      const transport = new SSEServerTransport("/messages", res);
      const sessionServer = makeServer(caller?.conversationId ?? null);
      sessions.set(transport.sessionId, {
        transport,
        server: sessionServer,
        authenticatedRunId: caller?.runId ?? null,
      });
      res.on("close", () => sessions.delete(transport.sessionId));
      await sessionServer.connect(transport).catch(() => undefined);
      return;
    }
    if (req.method === "POST" && url.startsWith("/messages")) {
      const query = new URL(url, "http://localhost").searchParams.get("sessionId");
      const header = req.headers["mcp-session-id"];
      const sessionId = query ?? (typeof header === "string" ? header : undefined);
      const session = typeof sessionId === "string" ? sessions.get(sessionId) : undefined;
      if (!session) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ code: "invalid_request", message: "unknown session" }));
        return;
      }
      if (tokenRegistry && caller && session.authenticatedRunId !== caller.runId) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(
          JSON.stringify({ code: "unauthorized", message: "token does not own this session" }),
        );
        return;
      }
      await session.transport.handlePostMessage(req, res, undefined).catch(() => undefined);
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: "not_found", message: url }));
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, resolve);
  });
  const address = httpServer.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const baseUrl = `http://${host}:${actualPort}`;

  return {
    url: `${baseUrl}/sse`,
    close() {
      return new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        setTimeout(() => httpServer.closeAllConnections(), 500);
      });
    },
  };
}
