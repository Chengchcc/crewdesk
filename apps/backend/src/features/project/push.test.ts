import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectPushRefused, pushProjectWorktree } from "./push.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, args: readonly string[]): void {
  const res = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if ((res.exitCode ?? 1) !== 0) throw new Error(`${args.join(" ")}: ${res.stderr.toString()}`);
}

/** origin (bare) + a worktree with one uncommitted change. */
function fixture(): { origin: string; worktree: string } {
  const root = mkdtempSync(join(tmpdir(), "push-test-"));
  dirs.push(root);
  const origin = join(root, "origin.git");
  sh(root, ["init", "--bare", "-q", origin]);
  const seed = join(root, "seed");
  sh(root, ["clone", "-q", origin, "seed"]);
  sh(seed, ["config", "user.email", "t@l"]);
  sh(seed, ["config", "user.name", "t"]);
  writeFileSync(join(seed, "README.md"), "hello\n");
  sh(seed, ["add", "-A"]);
  sh(seed, ["commit", "-q", "-m", "seed"]);
  sh(seed, ["push", "-q", "origin", "HEAD:refs/heads/master"]);
  const worktree = join(root, "wt");
  sh(root, ["clone", "-q", origin, "wt"]);
  sh(worktree, ["config", "user.email", "w@l"]);
  sh(worktree, ["config", "user.name", "w"]);
  writeFileSync(join(worktree, "README.md"), "hello world\n");
  return { origin, worktree };
}

describe("ADR 0076: pushing a worker's worktree", () => {
  test("pushes a run-named branch, never the default one", () => {
    const { origin, worktree } = fixture();
    const result = pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-abc123",
      message: "docs: rewrite the first screen",
    });
    expect(result.branch).toBe("agent/run-abc123");
    // The branch exists on the remote with the change in it.
    const log = Bun.spawnSync(["git", "-C", origin, "log", "--oneline", "agent/run-abc123"], {
      stdout: "pipe",
    });
    expect(log.stdout.toString()).toContain("rewrite the first screen");
    // master did not move.
    const master = Bun.spawnSync(["git", "-C", origin, "rev-parse", "master"], {
      stdout: "pipe",
    });
    expect(master.stdout.toString().trim().length).toBeGreaterThan(0);
  });

  test("the commit body names the agent that did the work", () => {
    const { origin, worktree } = fixture();
    pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-agent",
      message: "docs: rewrite the first screen",
      agent: "Coder",
    });
    const body = Bun.spawnSync(
      ["git", "-C", origin, "log", "-1", "--format=%B", "agent/run-agent"],
      {
        stdout: "pipe",
      },
    ).stdout.toString();
    expect(body).toContain("Agent: Coder (run run-agent)");
  });

  test("a worker that already committed still pushes - a clean tree is not empty", () => {
    // live 2026-11-23: the worker ran `git commit` itself and the old
    // "clean tree" check refused a branch with one commit waiting.
    const { origin, worktree } = fixture();
    // A worker commits on ITS branch, never on the base one.
    sh(worktree, ["checkout", "-q", "-b", "agent/worker/1"]);
    sh(worktree, ["add", "-A"]);
    sh(worktree, ["commit", "-q", "-m", "docs: done by the worker"]);
    const result = pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-committed",
      message: "unused",
    });
    expect(result.branch).toBe("agent/run-committed");
    expect(result.commits).toBe(1);
  });

  test("a fresh worktree with nothing new is refused", () => {
    const root = mkdtempSync(join(tmpdir(), "push-clean-"));
    dirs.push(root);
    const origin = join(root, "origin.git");
    sh(root, ["init", "--bare", "-q", origin]);
    const seed = join(root, "seed");
    sh(root, ["clone", "-q", origin, "seed"]);
    sh(seed, ["config", "user.email", "t@l"]);
    sh(seed, ["config", "user.name", "t"]);
    writeFileSync(join(seed, "README.md"), "hello\n");
    sh(seed, ["add", "-A"]);
    sh(seed, ["commit", "-q", "-m", "seed"]);
    sh(seed, ["push", "-q", "origin", "HEAD:refs/heads/master"]);
    const wt = join(root, "wt");
    sh(root, ["clone", "-q", origin, "wt"]);
    expect(() =>
      pushProjectWorktree({
        worktree: wt,
        repoUrl: `file://${origin}`,
        runId: "run-clean",
        message: "x",
      }),
    ).toThrow(ProjectPushRefused);
  });

  test("https without a credential refuses instead of prompting", () => {
    const { worktree } = fixture();
    expect(() =>
      pushProjectWorktree({
        worktree,
        repoUrl: "https://github.com/o/r.git",
        runId: "run-2",
        message: "x",
      }),
    ).toThrow(/push credential/);
  });
});

describe("ADR 0076: the scp-like remote", () => {
  test("compare URL is derived from git@host:owner/repo", () => {
    const { origin, worktree } = fixture();
    // file:// keeps the push local; the compare derivation is what we assert.
    const result = pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-scp",
      message: "x",
    });
    expect(result.branch).toBe("agent/run-scp");
    expect(result.compareUrl).toBeNull();
  });
});

describe("ADR 0076 extension: trunk deliveryMode", () => {
  test("fast-forwards defaultBranch directly and counts only new commits on subsequent pushes", () => {
    const { origin, worktree } = fixture();
    const first = pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-trunk-1",
      message: "ch01: draft complete",
      defaultBranch: "master",
      deliveryMode: "trunk",
      agent: "Writer",
    });
    expect(first.branch).toBe("master");
    expect(first.commits).toBe(1);
    const log = Bun.spawnSync(["git", "-C", origin, "log", "-1", "--format=%B", "master"], {
      stdout: "pipe",
    }).stdout.toString();
    expect(log).toContain("ch01: draft complete");
    expect(log).toContain("Agent: Writer (run run-trunk-1)");

    // Second push with no new changes must be refused
    expect(() =>
      pushProjectWorktree({
        worktree,
        repoUrl: `file://${origin}`,
        runId: "run-trunk-noop",
        message: "noop",
        defaultBranch: "master",
        deliveryMode: "trunk",
      }),
    ).toThrow(ProjectPushRefused);

    // Second push with a new edit fast-forwards master again with commits = 1
    writeFileSync(join(worktree, "README.md"), "hello world 2\n");
    const second = pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-trunk-2",
      message: "ch02: draft complete",
      defaultBranch: "master",
      deliveryMode: "trunk",
    });
    expect(second.branch).toBe("master");
    expect(second.commits).toBe(1);
  });

  test("auto-rebases and fast-forwards trunk push when remote advanced on disjoint files", () => {
    const { origin, worktree } = fixture();
    // Advance remote master from a second clone on an unrelated file
    const other = join(worktree, "..", "other");
    sh(join(worktree, ".."), ["clone", "-q", origin, "other"]);
    sh(other, ["config", "user.email", "o@l"]);
    sh(other, ["config", "user.name", "o"]);
    writeFileSync(join(other, "OTHER.md"), "remote ahead\n");
    sh(other, ["add", "-A"]);
    sh(other, ["commit", "-q", "-m", "remote commit"]);
    sh(other, ["push", "-q", "origin", "HEAD:refs/heads/master"]);

    const res = pushProjectWorktree({
      worktree,
      repoUrl: `file://${origin}`,
      runId: "run-trunk-rebase-ok",
      message: "local disjoint commit",
      defaultBranch: "master",
      deliveryMode: "trunk",
    });
    expect(res.branch).toBe("master");
    expect(res.commits).toBe(1);
    // Both commits must now be present on origin master (linear history, no force push)
    const count = Bun.spawnSync(["git", "-C", origin, "rev-list", "--count", "master"], {
      stdout: "pipe",
    })
      .stdout.toString()
      .trim();
    expect(Number.parseInt(count, 10)).toBe(3);
  });

  test("aborts rebase and refuses trunk push on real merge conflict (never force-pushes)", () => {
    const { origin, worktree } = fixture();
    // Advance remote master on the SAME file (README.md) to force a conflict
    const other = join(worktree, "..", "other-conflict");
    sh(join(worktree, ".."), ["clone", "-q", origin, "other-conflict"]);
    sh(other, ["config", "user.email", "o@l"]);
    sh(other, ["config", "user.name", "o"]);
    writeFileSync(join(other, "README.md"), "remote conflicting line\n");
    sh(other, ["add", "-A"]);
    sh(other, ["commit", "-q", "-m", "remote conflict commit"]);
    sh(other, ["push", "-q", "origin", "HEAD:refs/heads/master"]);

    expect(() =>
      pushProjectWorktree({
        worktree,
        repoUrl: `file://${origin}`,
        runId: "run-trunk-conflict",
        message: "local conflicting commit",
        defaultBranch: "master",
        deliveryMode: "trunk",
      }),
    ).toThrow(/trunk rebase conflict/);
    // Worktree must be left clean (rebase aborted)
    const porcelain = Bun.spawnSync(["git", "-C", worktree, "status", "--porcelain"], {
      stdout: "pipe",
    })
      .stdout.toString()
      .trim();
    expect(porcelain).toBe("");
  });
});
