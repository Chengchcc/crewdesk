import { describe, expect, test } from "bun:test";
import { decodeRouteParam } from "./route-param";

describe("decodeRouteParam", () => {
  test("decodes workflow and eval conversation ids with percent-encoded colons", () => {
    expect(decodeRouteParam("workflow%3Ac96b9c50af6c40dab3e5c1c580%3Alint")).toBe(
      "workflow:c96b9c50af6c40dab3e5c1c580:lint",
    );
    expect(decodeRouteParam("eval%3Arun1%3Agolden-05%3A0")).toBe("eval:run1:golden-05:0");
  });

  test("preserves plain ids and safely returns malformed escape sequences", () => {
    expect(decodeRouteParam("workflow:c96b9c50af6c40dab3e5c1c580:lint")).toBe(
      "workflow:c96b9c50af6c40dab3e5c1c580:lint",
    );
    expect(decodeRouteParam("plain-id-123")).toBe("plain-id-123");
    expect(decodeRouteParam("bad%E0%A4%A")).toBe("bad%E0%A4%A");
  });
});
