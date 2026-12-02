import { describe, expect, test } from "bun:test";
import {
  cacheHitRatePct,
  cacheHitToneClass,
  fmtTokens,
  fmtTokPerSec,
  totalUsageTokens,
} from "./UsagePanel";

describe("UsagePanel usage and cache metrics", () => {
  test("totalUsageTokens sums uncached input, cache read, cache write, and output", () => {
    expect(
      totalUsageTokens({
        runs: 10,
        inputTokens: 24_592_097,
        cacheReadTokens: 33_075_200,
        cacheWriteTokens: 100_000,
        outputTokens: 392_951,
        costUsd: 12.34,
      }),
    ).toBe(58_160_248);
  });

  test("cacheHitRatePct computes cacheRead / (input + cacheRead + cacheWrite)", () => {
    expect(
      cacheHitRatePct({
        runs: 1,
        inputTokens: 20,
        cacheReadTokens: 80,
        cacheWriteTokens: 0,
        outputTokens: 10,
        costUsd: 0,
      }),
    ).toBeCloseTo(80, 5);
    expect(
      cacheHitRatePct({
        runs: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        costUsd: 0,
      }),
    ).toBeNull();
  });

  test("cacheHitToneClass maps thresholds to ok / warn / err", () => {
    expect(cacheHitToneClass(null)).toBe("text-(--mute)");
    expect(cacheHitToneClass(85)).toBe("text-(--ok)");
    expect(cacheHitToneClass(62)).toBe("text-amber-400");
    expect(cacheHitToneClass(35)).toBe("text-(--err)");
  });

  test("fmtTokens formats M, k, and small integers", () => {
    expect(fmtTokens(58_160_248)).toBe("58.16M");
    expect(fmtTokens(12_500)).toBe("12.5k");
    expect(fmtTokens(420)).toBe("420");
  });

  test("fmtTokPerSec formats output generation speed cleanly", () => {
    expect(fmtTokPerSec(null)).toBeNull();
    expect(fmtTokPerSec(0)).toBeNull();
    expect(fmtTokPerSec(42.8)).toBe("42.8 tok/s");
    expect(fmtTokPerSec(136.8)).toBe("137 tok/s");
  });
});
