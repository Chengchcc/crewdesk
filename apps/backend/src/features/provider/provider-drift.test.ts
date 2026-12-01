import { describe, expect, test } from "bun:test";
import { BUILTIN_CATALOG } from "@chengchenccc/ai";
import { buildAcpSpawnEnv } from "../agent-run/acp/transport.js";
import { KNOWN_PROVIDERS } from "./service.js";

/** Transport variants that are not separate products: they share the same
 *  credentials as their base provider, so the UI must not list them twice. */
const API_VARIANTS = new Set(["openaiResponses"]);

describe("the provider list and the model catalogue agree", () => {
  const catalog = BUILTIN_CATALOG.providers;
  const catalogIds = Object.keys(catalog).filter((id) => !API_VARIANTS.has(id));
  const listed = KNOWN_PROVIDERS.map((p) => p.id);

  test("every catalogue provider is configurable in the UI", () => {
    // This is the gap the Z.AI work walked into: the catalogue gained `zai`,
    // the model picker listed its models, and the provider row — the thing
    // that makes a key appear configured — silently did not exist.
    expect(catalogIds.filter((id) => !listed.includes(id))).toEqual([]);
  });

  test("no provider is listed that the catalogue cannot serve", () => {
    expect(listed.filter((id) => !catalogIds.includes(id))).toEqual([]);
  });

  test("both lists read the same environment variable for a key", () => {
    for (const def of KNOWN_PROVIDERS) {
      const entry = catalog[def.id];
      if (!entry) continue;
      expect(def.apiKeyEnv).toBe(entry.apiKeyEnv);
    }
  });

  test("ACP child spawn env forwards every catalog provider key and baseUrl env", () => {
    // Regression guard: ZAI_API_KEY was in BUILTIN_CATALOG and KNOWN_PROVIDERS
    // but missing from FORWARDED_KEYS / ACP_EXTRA_FORWARDED_KEYS, so oma --mode acp
    // skipped the zai provider and rejected zai/glm-5.4 as "model not found in catalog".
    const surface: Record<string, string> = {};
    for (const def of KNOWN_PROVIDERS) {
      surface[def.apiKeyEnv] = `key-${def.id}`;
      if (def.baseUrlEnv) surface[def.baseUrlEnv] = `https://example.invalid/${def.id}`;
    }
    const spawned = buildAcpSpawnEnv(surface);
    for (const def of KNOWN_PROVIDERS) {
      expect(spawned[def.apiKeyEnv]).toBe(`key-${def.id}`);
      if (def.baseUrlEnv) {
        expect(spawned[def.baseUrlEnv]).toBe(`https://example.invalid/${def.id}`);
      }
    }
  });
});
