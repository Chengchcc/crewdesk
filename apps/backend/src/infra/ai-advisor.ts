import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  BUILTIN_CATALOG,
  buildAllModels,
  createModelRuntime,
  createProvider,
  type ModelRuntime,
  parseCatalogYAML,
} from "@chengchenccc/ai";
import type { AIMessageChunk, Message } from "@chengchenccc/message";

export interface AiAdvisorDeps {
  /** Optional explicit `<provider>/<model>` preference (e.g. `config.summaryModel`). */
  readonly preferredModel?: string;
  /** Optional OMA_HOME directory containing custom `models.yml`. Defaults to `~/.oma`. */
  readonly omaHome?: string;
  /** Resolve provider API key / baseUrl dynamically (from ProviderService). */
  readonly credentialFor: (providerId: string) => { apiKey?: string; baseUrl?: string };
  /** List configured providers so we can pick a fast available model when preferredModel is unset. */
  readonly listConfiguredProviders: () => readonly string[];
}

export interface AiJsonAdvisor {
  /** Ask a fast configured LLM to return a JSON object. Returns `null` when no
   *  model is configured, on timeout, or on malformed JSON — callers always
   *  fall back cleanly to deterministic heuristics. */
  askJson<T>(input: {
    systemPrompt: string;
    userPrompt: string;
    modelOverride?: string;
    timeoutMs?: number;
  }): Promise<{ data: T; modelId: string } | null>;
}

const FAST_MODEL_PREFERENCE = [
  "deepseek/deepseek-flash",
  "deepseek/deepseek-chat",
  "anthropic/claude-haiku-4-5",
  "openai/gpt-4o-mini",
  "groq/llama-3.3-70b-versatile",
] as const;

function buildMergedRuntime(omaHomeOverride?: string): {
  runtime: ModelRuntime;
  modelsByProvider: Map<string, string[]>;
} {
  const runtime = createModelRuntime();
  const merged = { providers: { ...BUILTIN_CATALOG.providers } };

  const omaHome = omaHomeOverride || join(homedir(), ".oma");
  const userCatalogPath = join(omaHome, "models.yml");
  if (existsSync(userCatalogPath)) {
    try {
      const parsed = parseCatalogYAML(readFileSync(userCatalogPath, "utf8"));
      for (const [providerId, spec] of Object.entries(parsed.providers)) {
        const existing = merged.providers[providerId];
        merged.providers[providerId] = existing
          ? {
              ...existing,
              ...spec,
              models: { ...existing.models, ...spec.models },
            }
          : spec;
      }
    } catch {
      // Ignore malformed optional user models.yml; builtin catalog still works.
    }
  }

  const modelsByProvider = new Map<string, string[]>();
  const built = buildAllModels(merged);
  for (const [providerId, entry] of Object.entries(built)) {
    runtime.registerProvider(
      createProvider({
        id: providerId,
        name: providerId,
        baseUrl: entry.spec.baseUrl,
        auth: {},
        models: entry.models,
      }),
    );
    modelsByProvider.set(
      providerId,
      entry.models.map((m) => m.id),
    );
  }
  return { runtime, modelsByProvider };
}

/** Extract the outermost JSON object from an LLM reply (handles ```json fences). */
export function extractJsonObject<T>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object") return parsed as T;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(candidate.slice(start, end + 1));
        if (sliced && typeof sliced === "object") return sliced as T;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function createAiJsonAdvisor(deps: AiAdvisorDeps): AiJsonAdvisor {
  let cached: { runtime: ModelRuntime; modelsByProvider: Map<string, string[]> } | null = null;
  const getRuntime = () => {
    if (!cached) cached = buildMergedRuntime(deps.omaHome);
    return cached;
  };

  function pickModel(
    modelOverride?: string,
  ): { providerId: string; modelId: string; spec: string } | null {
    const { modelsByProvider } = getRuntime();
    const configured = new Set(deps.listConfiguredProviders());
    const hasCred = (providerId: string) => {
      if (configured.has(providerId)) return true;
      const cred = deps.credentialFor(providerId);
      return Boolean(cred.apiKey);
    };

    const trySpec = (spec: string | undefined) => {
      if (!spec) return null;
      const slash = spec.indexOf("/");
      if (slash <= 0 || slash === spec.length - 1) return null;
      const providerId = spec.slice(0, slash);
      const modelId = spec.slice(slash + 1);
      const models = modelsByProvider.get(providerId);
      if (!models?.includes(modelId) || !hasCred(providerId)) return null;
      return { providerId, modelId, spec };
    };

    const explicit = trySpec(modelOverride);
    if (explicit) return explicit;

    const pref = trySpec(deps.preferredModel);
    if (pref) return pref;

    for (const candidate of FAST_MODEL_PREFERENCE) {
      const hit = trySpec(candidate);
      if (hit) return hit;
    }

    for (const [providerId, models] of modelsByProvider) {
      if (!hasCred(providerId) || models.length === 0) continue;
      const modelId = models[0]!;
      return { providerId, modelId, spec: `${providerId}/${modelId}` };
    }
    return null;
  }

  return {
    async askJson<T>({
      systemPrompt,
      userPrompt,
      modelOverride,
      timeoutMs = 25_000,
    }: {
      systemPrompt: string;
      userPrompt: string;
      modelOverride?: string;
      timeoutMs?: number;
    }): Promise<{ data: T; modelId: string } | null> {
      const target = pickModel(modelOverride);
      if (!target) return null;
      const { runtime } = getRuntime();
      const credential = deps.credentialFor(target.providerId);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const messages: Message[] = [
          { role: "system", text: systemPrompt },
          { role: "user", text: userPrompt },
        ];
        const stream = runtime.stream(target.providerId, target.modelId, messages, {
          ...(credential.apiKey ? { apiKey: credential.apiKey } : {}),
          ...(credential.baseUrl ? { baseUrl: credential.baseUrl } : {}),
          signal: controller.signal,
        }) as AsyncIterable<AIMessageChunk>;
        let out = "";
        for await (const chunk of stream) {
          if (chunk.delta?.type === "text" && chunk.delta.text) out += chunk.delta.text;
        }
        const parsed = extractJsonObject<T>(out);
        if (!parsed) return null;
        return { data: parsed, modelId: target.spec };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
