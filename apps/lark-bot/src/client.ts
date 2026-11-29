import type { App } from "@chengchenccc/backend/app";
import type { Treaty } from "@elysiajs/eden";
import { treaty } from "@elysiajs/eden";

type AppClient = Treaty.Create<App>;

const DEFAULT_BACKEND_TIMEOUT_MS = 30_000;

function timeoutFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(DEFAULT_BACKEND_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
}

export function createClient(backendUrl: string, token: string | null): AppClient {
  const headers: Record<string, string> = {};
  if (token) headers["x-auth-token"] = token;
  return treaty<App>(backendUrl, { headers, fetcher: timeoutFetch as typeof fetch });
}
