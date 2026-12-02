import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canSandbox, runInSandbox } from "./index.js";

test("runs a script and returns its output", async () => {
  const r = await runInSandbox({
    code: `export default async (ctx) => ({ echo: ctx.msg, doubled: ctx.n * 2 });`,
    input: { msg: "hi", n: 21 },
    timeoutMs: 15_000,
  });
  expect(r.exitCode).toBe(0);
  expect(r.output).toEqual({ echo: "hi", doubled: 42 });
});

test("captures stdout and stderr", async () => {
  const r = await runInSandbox({
    code: `export default async () => { console.log("out-line"); console.error("err-line"); return { ok: true }; };`,
    input: {},
  });
  expect(r.stdout).toContain("out-line");
  expect(r.stderr).toContain("err-line");
  expect(r.output).toEqual({ ok: true });
});

test("script error surfaces on stderr with non-zero exit", async () => {
  const r = await runInSandbox({
    code: `export default async () => { throw new Error("boom"); };`,
    input: {},
  });
  expect(r.exitCode).not.toBe(0);
  expect(r.stderr).toContain("boom");
  expect(r.output).toBeNull();
});

test("timeout kills the process", async () => {
  await expect(
    runInSandbox({
      code: `export default async () => { await new Promise(() => {}); };`,
      input: {},
      timeoutMs: 1_000,
    }),
  ).rejects.toThrow(/timed out/);
});

const HAS_SETSID = Bun.which("setsid") !== null;

test.skipIf(!HAS_SETSID)(
  "timeout throws even when a detached grandchild holds stdout (H3)",
  async () => {
    // `setsid sleep` escapes the process group and inherits our stdout
    // pipe: EOF never arrives after the tree kill, so the old EOF-gated
    // Promise.all hung until the daemon exited. Completion is now gated
    // on proc.exited with a bounded post-exit drain.
    const start = Date.now();
    await expect(
      runInSandbox({
        // Explicit inherit: the daemon's stdout IS the sandbox's pipe (a
        // default-stdio spawn gets its own pipe and holds nothing).
        code: `export default async () => {
  const daemon = Bun.spawn(["setsid", "sleep", "5"], { stdout: "inherit", stderr: "inherit" });
  await daemon.exited;
  return { ok: true };
};`,
        input: {},
        timeoutMs: 1_500,
      }),
    ).rejects.toThrow(/timed out/);
    expect(Date.now() - start).toBeLessThan(5_000);
  },
  30_000,
);

test("minimal env — no host env leakage by default", async () => {
  const r = await runInSandbox({
    code: `export default async () => ({ hasSecret: typeof process.env.SANDBOX_LEAK_TEST !== "undefined" });`,
    input: {},
    env: {},
  });
  expect(r.output).toEqual({ hasSecret: false });
});

// See canSandbox(): hosted runners can install bwrap while refusing the
// namespaces isolation needs, so presence is not capability.
const HAS_BWRAP = canSandbox();

test("isolation cuts network and hides denied dirs (H2)", async () => {
  if (!HAS_BWRAP) return;
  const secretDir = mkdtempSync(join(tmpdir(), "sbx-secret-"));
  writeFileSync(join(secretDir, "secret.txt"), "topsecret");
  const r = await runInSandbox({
    code: `export default async () => {
  let netBlocked = false;
  try {
    await fetch("http://example.com/", { signal: AbortSignal.timeout(2_000) });
  } catch {
    netBlocked = true;
  }
  let readBlocked = false;
  try {
    await Bun.file(${JSON.stringify(join(secretDir, "secret.txt"))}).text();
  } catch {
    readBlocked = true;
  }
  return { netBlocked, readBlocked };
};`,
    isolation: { noNetwork: true, denyReadDirs: [secretDir] },
    timeoutMs: 20_000,
  });
  expect(r.exitCode).toBe(0);
  expect(r.output).toEqual({ netBlocked: true, readBlocked: true });
  rmSync(secretDir, { recursive: true, force: true });
}, 30_000);

test("isolation wrapper does not disturb normal execution (H2)", async () => {
  if (!HAS_BWRAP) return;
  const r = await runInSandbox({
    code: `export default async () => ({ echo: 41 + 1 });`,
    isolation: { noNetwork: true, denyReadDirs: ["/nonexistent-h2"] },
    timeoutMs: 20_000,
  });
  expect(r.exitCode).toBe(0);
  expect(r.output).toEqual({ echo: 42 });
});

test("explicit cwd inside a denied parent dir stays writable without leaking script files", async () => {
  const parent = mkdtempSync(join(tmpdir(), "sbx-parent-"));
  const worktree = join(parent, "workspaces", "req1", "proj1");
  writeFileSync(join(parent, "secret.db"), "private");
  const { existsSync, mkdirSync, readFileSync } = await import("node:fs");
  mkdirSync(worktree, { recursive: true });
  writeFileSync(join(worktree, "README.md"), "before\n");
  try {
    const r = await runInSandbox({
      cwd: worktree,
      keepCwd: true,
      code: `export default async () => {
  const fs = await import("node:fs");
  const before = fs.readFileSync("./README.md", "utf8").trim();
  fs.writeFileSync("./README.md", before + "-after\\n");
  let siblingBlocked = false;
  try {
    fs.readFileSync(${JSON.stringify(join(parent, "secret.db"))}, "utf8");
  } catch {
    siblingBlocked = true;
  }
  return { before, siblingBlocked };
};`,
      isolation: HAS_BWRAP ? { noNetwork: true, denyReadDirs: [parent] } : undefined,
      timeoutMs: 20_000,
    });
    expect(r.exitCode).toBe(0);
    expect(readFileSync(join(worktree, "README.md"), "utf8")).toBe("before-after\n");
    expect(existsSync(join(worktree, "script.ts"))).toBe(false);
    expect(existsSync(join(worktree, "__sandbox_main.ts"))).toBe(false);
    if (HAS_BWRAP) {
      expect(r.output).toEqual({ before: "before", siblingBlocked: true });
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}, 30_000);
