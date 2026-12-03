import type { Database } from "bun:sqlite";
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { LarkBotArgs } from "./args.js";
import { listConversationBindings, openBindings } from "./bindings-sqlite.js";
import { createClient } from "./client.js";
import { safeAgentId } from "./safe-agent-id.js";

export interface BootstrapState {
  db: Database;
  selfAgentName: string;
  restoredConversationIds: string[];
  botDisplayName: string | null;
  webUrl: string | null;
  pidFile: string;
}

const AgentBootstrapSchema = z.object({
  name: z.unknown(),
  lark: z
    .object({
      enabled: z.boolean().optional(),
      webUrl: z.string().nullable().optional(),
    })
    .optional(),
});

function releasePidLock(pidFile: string): void {
  try {
    unlinkSync(pidFile);
  } catch {
    /* best-effort */
  }
}

/** Acquire a PID file lock atomically (`O_CREAT | O_EXCL`). Returns the lock path on success, exits on conflict. */
function acquirePidLock(stateRoot: string, agentId: string): string {
  const dir = join(stateRoot, "lark-bot", safeAgentId(agentId));
  const pidFile = join(dir, "pid");
  const ourPid = String(process.pid);
  mkdirSync(dir, { recursive: true });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(pidFile, "wx");
      try {
        writeSync(fd, ourPid);
      } finally {
        closeSync(fd);
      }
      return pidFile;
    } catch (err) {
      const code = typeof err === "object" && err !== null && "code" in err ? err.code : undefined;
      if (code !== "EEXIST") throw err;

      // File already exists: inspect owner PID.
      let existing: string;
      try {
        existing = readFileSync(pidFile, "utf-8").trim();
      } catch {
        // Vanished between openSync and readFileSync — retry create.
        continue;
      }
      const oldPid = parseInt(existing, 10);
      if (oldPid && Number.isFinite(oldPid)) {
        if (oldPid === process.pid) {
          return pidFile;
        }
        try {
          process.kill(oldPid, 0);
          console.error(`[lark-bot] another instance is already running (pid=${oldPid}) — exiting`);
          process.exit(0);
        } catch {
          // Stale PID — remove and retry exclusive create once.
        }
      }
      releasePidLock(pidFile);
    }
  }

  console.error(`[lark-bot] another instance acquired ${pidFile} concurrently — exiting`);
  process.exit(0);
}

/**
 * Startup: acquire PID lock, fetch agent info, open sqlite, scan existing chat bindings for AHP watcher recovery.
 * If agent is archived/not found, exit cleanly (registry won't restart).
 */
export async function bootstrap(args: LarkBotArgs): Promise<BootstrapState> {
  // Acquire PID lock before anything else — prevents duplicate instances
  const pidFile = acquirePidLock(args.stateRoot, args.agentId);

  const client = createClient(args.backendUrl, args.backendAuthToken);

  // Fetch agent info
  let selfAgentName: string;
  let webUrl: string | null = null;
  try {
    const { data, error, status } = await client.api.agents({ id: args.agentId }).get();
    if (status === 404) {
      releasePidLock(pidFile);
      console.error(`[lark-bot] agent ${args.agentId} not found or archived — graceful exit`);
      process.exit(0);
    }
    if (error) {
      throw new Error(`Failed to fetch agent: ${JSON.stringify(error)}`);
    }
    const parsed = AgentBootstrapSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error("invalid agent response: expected object");
    }
    if (parsed.data.lark?.enabled === false) {
      releasePidLock(pidFile);
      console.error(`[lark-bot] agent ${args.agentId} lark disabled — graceful exit`);
      process.exit(0);
    }
    selfAgentName =
      args.agentName ??
      (typeof parsed.data.name === "string" ? parsed.data.name : String(parsed.data.name));
    const configuredUrl = parsed.data.lark?.webUrl?.trim();
    if (configuredUrl) webUrl = configuredUrl;
  } catch (err) {
    releasePidLock(pidFile);
    if (err instanceof TypeError) {
      console.error(`[lark-bot] backend unreachable: ${err.message}`);
      process.exit(1); // registry will restart
    }
    throw err;
  }

  // Validate botDisplayName
  if (!args.botDisplayName) {
    console.warn(`[lark-bot] botDisplayName missing — group @mention detection disabled, p2p only`);
  }

  // Open bindings database
  const db = openBindings(args.agentId, args.stateRoot);

  // Scan existing conversation bindings for AHP watcher recovery
  const bindings = listConversationBindings(db);
  const restoredConversationIds = bindings.map((b) => b.conversationId);
  if (restoredConversationIds.length > 0) {
    console.log(`[lark-bot] restored ${restoredConversationIds.length} conversation bindings`);
  }

  return {
    db,
    selfAgentName,
    restoredConversationIds,
    botDisplayName: args.botDisplayName,
    webUrl,
    pidFile,
  };
}
