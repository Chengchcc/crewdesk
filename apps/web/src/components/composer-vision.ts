import type { ChatModelOverride } from "@/lib/api";

export interface VisionHarnessModel {
  readonly value: string;
  readonly name: string;
}

export interface VisionHarnessEntry {
  readonly key: string;
  readonly name: string;
  readonly currentModel?: string | null;
  readonly models: readonly VisionHarnessModel[];
}

export interface VisionModelInfo {
  readonly id: string;
  readonly name?: string;
  readonly available?: boolean;
  readonly input?: readonly string[];
}

export interface VisionProviderEntry {
  readonly id: string;
  readonly models: readonly VisionModelInfo[];
}

export interface AgentDefaultModel {
  readonly harness?: string | null;
  readonly model?: string | null;
}

export interface ComposerVisionState {
  /** Effective model id that will run the next turn (null when unknown). */
  readonly effectiveModelId: string | null;
  /** Effective display label for UI copy. */
  readonly effectiveModelLabel: string | null;
  /** `true` if known vision-capable, `false` if known text-only, `null` if unknown. */
  readonly supportsVision: boolean | null;
  /** Best one-click switch target when `supportsVision === false`. */
  readonly recommendedOverride: ChatModelOverride | null;
  readonly recommendedLabel: string | null;
}

interface IndexedModel {
  readonly compositeId: string;
  readonly providerId: string;
  readonly name: string;
  readonly available: boolean;
  readonly supportsVision: boolean;
}

function stripProvider(modelId: string): string {
  const idx = modelId.indexOf("/");
  return idx >= 0 ? modelId.slice(idx + 1) : modelId;
}

function providerOf(modelId: string): string | null {
  const idx = modelId.indexOf("/");
  return idx > 0 ? modelId.slice(0, idx) : null;
}

/** Build lookup maps for model vision capability from `/api/models` providers. */
export function indexModelVision(providers: readonly VisionProviderEntry[]): {
  byComposite: Map<string, IndexedModel>;
  byBare: Map<string, IndexedModel>;
} {
  const byComposite = new Map<string, IndexedModel>();
  const byBare = new Map<string, IndexedModel>();
  for (const p of providers) {
    for (const m of p.models) {
      const compositeId = m.id.includes("/") ? m.id : `${p.id}/${m.id}`;
      const bare = stripProvider(compositeId);
      const entry: IndexedModel = {
        compositeId,
        providerId: p.id,
        name: m.name || bare,
        available: m.available !== false,
        supportsVision: Array.isArray(m.input) ? m.input.includes("image") : false,
      };
      byComposite.set(compositeId, entry);
      if (!byBare.has(bare)) byBare.set(bare, entry);
    }
  }
  return { byComposite, byBare };
}

/** Whether a harness model value (`provider/model` or bare id) is known to support image input. */
export function modelSupportsVision(
  modelValue: string,
  providers: readonly VisionProviderEntry[],
): boolean | null {
  const { byComposite, byBare } = indexModelVision(providers);
  const hit = byComposite.get(modelValue) ?? byBare.get(stripProvider(modelValue));
  return hit ? hit.supportsVision : null;
}

/** Resolve whether the composer's next turn can see attached images, and pick
 *  the best one-click vision model switch (preferring same harness + same provider). */
export function resolveComposerVisionState(opts: {
  override: ChatModelOverride | null;
  agentDefault?: AgentDefaultModel | null;
  harnesses: readonly VisionHarnessEntry[];
  providers: readonly VisionProviderEntry[];
}): ComposerVisionState {
  const { override, agentDefault, harnesses, providers } = opts;
  const { byComposite, byBare } = indexModelVision(providers);

  const lookup = (modelId: string | null | undefined): IndexedModel | undefined => {
    if (!modelId) return undefined;
    return byComposite.get(modelId) ?? byBare.get(stripProvider(modelId));
  };

  let harnessKey: string;
  let effectiveModelId: string | null;

  if (override) {
    harnessKey = override.modelId.startsWith("acp/") ? override.modelId.slice(4) : override.modelId;
    const h = harnesses.find((entry) => entry.key === harnessKey);
    effectiveModelId = override.harnessModel ?? h?.currentModel ?? null;
  } else {
    harnessKey = agentDefault?.harness || "oma";
    const h = harnesses.find((entry) => entry.key === harnessKey);
    effectiveModelId = agentDefault?.model ?? h?.currentModel ?? null;
  }

  const activeInfo = lookup(effectiveModelId);
  const effectiveModelLabel =
    activeInfo?.name ?? (effectiveModelId ? stripProvider(effectiveModelId) : null);

  if (!activeInfo) {
    return {
      effectiveModelId,
      effectiveModelLabel,
      supportsVision: null,
      recommendedOverride: null,
      recommendedLabel: null,
    };
  }

  if (activeInfo.supportsVision) {
    return {
      effectiveModelId,
      effectiveModelLabel,
      supportsVision: true,
      recommendedOverride: null,
      recommendedLabel: null,
    };
  }

  const activeProvider = providerOf(effectiveModelId ?? "") ?? activeInfo.providerId;
  const candidates: Array<{
    score: number;
    override: ChatModelOverride;
    label: string;
  }> = [];

  for (const h of harnesses) {
    const sameHarness = h.key === harnessKey;
    for (const m of h.models) {
      const info = lookup(m.value);
      if (!info?.supportsVision || !info.available) continue;
      const sameProvider = (providerOf(m.value) ?? info.providerId) === activeProvider;
      const score = (sameHarness ? 10 : 0) + (sameProvider ? 5 : 0);
      candidates.push({
        score,
        override: {
          backendKind: "acp",
          modelId: `acp/${h.key}`,
          harnessModel: m.value,
          reasoningEffort: override?.reasoningEffort,
        },
        label: info.name || stripProvider(m.value),
      });
    }
  }

  // Fallback while `/api/harnesses` is still probing (e.g. cold start when an
  // external harness times out): `/api/models` already lists every oma model.
  if (candidates.length === 0 && (harnessKey === "oma" || harnesses.length === 0)) {
    for (const info of byComposite.values()) {
      if (!info.supportsVision || !info.available) continue;
      const sameProvider = info.providerId === activeProvider;
      candidates.push({
        score: sameProvider ? 15 : 10,
        override: {
          backendKind: "acp",
          modelId: "acp/oma",
          harnessModel: info.compositeId,
          reasoningEffort: override?.reasoningEffort,
        },
        label: info.name,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0] ?? null;

  return {
    effectiveModelId,
    effectiveModelLabel,
    supportsVision: false,
    recommendedOverride: best?.override ?? null,
    recommendedLabel: best?.label ?? null,
  };
}
