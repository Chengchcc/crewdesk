import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Project facts the mirror/worktree plumbing needs (subset of ProjectRow). */
export interface WorktreeProject {
  readonly projectId: string;
  readonly repoUrl: string;
  readonly defaultBranch: string | null;
}

/** Extract a local filesystem path from a `file://` repo URL, or null. */
export function localRepoPathOf(repoUrl: string): string | null {
  if (!repoUrl.startsWith("file://")) return null;
  try {
    return fileURLToPath(repoUrl);
  } catch {
    return null;
  }
}

/** When a human adopts a brand-new `file://` project whose directory does not
 *  exist yet (or is an empty directory with no `.git`), initialize a local git
 *  repository with an initial empty commit so the very first worker dispatch
 *  never deadlocks on `git clone --mirror` / `git worktree add`. Existing
 *  non-empty directories or initialized repositories are never touched. */
export async function bootstrapLocalRepoIfEmpty(repoUrl: string): Promise<boolean> {
  const localPath = localRepoPathOf(repoUrl);
  if (localPath === null) return false;
  const hasGit = existsSync(join(localPath, ".git"));
  if (hasGit) {
    // Already has a commit → leave untouched.
    const hasHead =
      (await Bun.$`git -C ${localPath} rev-parse --verify HEAD`.nothrow().quiet()).exitCode === 0;
    if (hasHead) return false;
    // Initialized `.git` with 0 commits (unborn HEAD): add an empty root commit
    // without touching any working-tree files so `git clone --mirror` / `worktree add` works.
    const who = await resolveGitIdentity();
    const name = who?.name ?? "my-agent-team";
    const email = who?.email ?? "agent@local";
    const committed =
      await Bun.$`git -C ${localPath} -c user.name=${name} -c user.email=${email} commit --allow-empty -m "chore: initialize local repository"`
        .nothrow()
        .quiet();
    return committed.exitCode === 0;
  }
  if (existsSync(localPath)) {
    try {
      if (readdirSync(localPath).length > 0) return false;
    } catch {
      return false;
    }
  } else {
    mkdirSync(localPath, { recursive: true });
  }
  const initRes = await Bun.$`git init -b main ${localPath}`.nothrow().quiet();
  if (initRes.exitCode !== 0) return false;
  const who = await resolveGitIdentity();
  const name = who?.name ?? "my-agent-team";
  const email = who?.email ?? "agent@local";
  await Bun.$`git -C ${localPath} -c user.name=${name} -c user.email=${email} commit --allow-empty -m "chore: initialize local repository"`
    .nothrow()
    .quiet();
  return true;
}

/** Ensure the shared bare mirror exists and is fresh (clone --mirror on
 *  first use, ff-only fetch of defaultBranch afterwards). Concurrent-safe:
 *  the clone writes to `<id>.git.tmp` then renames; a stale tmp is removed
 *  first. Returns the mirror path. */
export async function ensureMirror(dataDir: string, project: WorktreeProject): Promise<string> {
  const mirror = join(dataDir, "projects", `${project.projectId}.git`);
  const tmp = `${mirror}.tmp`;
  if (existsSync(mirror)) {
    const currentUrl = (
      await Bun.$`git -C ${mirror} remote get-url origin`.nothrow().quiet().text()
    ).trim();
    if (currentUrl && currentUrl !== project.repoUrl) {
      await Bun.$`git -C ${mirror} remote set-url origin -- ${project.repoUrl}`.nothrow().quiet();
    }
    if (project.defaultBranch) {
      await Bun.$`git -C ${mirror} fetch -q origin -- ${project.defaultBranch}:${project.defaultBranch}`
        .nothrow()
        .quiet();
    }
    return mirror;
  }
  if (existsSync(tmp)) rmSync(tmp, { recursive: true, force: true });
  const cloned = await Bun.$`git clone --mirror ${project.repoUrl} ${tmp}`.nothrow().quiet();
  if (cloned.exitCode !== 0) {
    if (existsSync(tmp)) rmSync(tmp, { recursive: true, force: true });
    const stderr = cloned.stderr.toString().trim();
    const localPath = localRepoPathOf(project.repoUrl);
    if (localPath !== null && !existsSync(join(localPath, ".git"))) {
      throw new Error(
        `local repository "${localPath}" is not an initialized git repository` +
          (stderr ? ` (${stderr})` : "") +
          `. Initialize it with: mkdir -p "${localPath}" && git -C "${localPath}" init -b main && git -C "${localPath}" commit --allow-empty -m "init"`,
      );
    }
    throw new Error(
      `git clone --mirror failed for ${project.repoUrl} (exit ${cloned.exitCode})` +
        (stderr ? `: ${stderr}` : ""),
    );
  }
  renameSync(tmp, mirror);
  return mirror;
}

/** The operator's git identity, from the host's config. Absent config = null,
 *  and the checkout keeps git's default rather than inventing an identity. */
export async function resolveGitIdentity(): Promise<{ name: string; email: string } | null> {
  const name = (await Bun.$`git config --get user.name`.nothrow().quiet().text()).trim();
  const email = (await Bun.$`git config --get user.email`.nothrow().quiet().text()).trim();
  if (name === "" || email === "") return null;
  return { name, email };
}

/** Write an identity into a worktree unless it already has a real one. */
export async function applyGitIdentity(worktree: string): Promise<void> {
  const current = (
    await Bun.$`git -C ${worktree} config --get user.email`.nothrow().quiet().text()
  ).trim();
  if (current !== "" && current !== "you@example.com") return;
  const who = await resolveGitIdentity();
  if (who === null) return;
  await Bun.$`git -C ${worktree} config user.name ${who.name}`.nothrow().quiet();
  await Bun.$`git -C ${worktree} config user.email ${who.email}`.nothrow().quiet();
}

/** Exclude generated runtime files (`.mcp.json`, `.oma/`) in the common
 *  git dir's `info/exclude` so checkouts stay clean without modifying tracked
 *  `.gitignore`. */
export async function excludeGeneratedFiles(worktree: string): Promise<void> {
  const gitDir = (
    await Bun.$`git -C ${worktree} rev-parse --git-path info/exclude`.nothrow().quiet().text()
  ).trim();
  if (gitDir === "") return;
  const target = gitDir.startsWith("/") ? gitDir : `${worktree}/${gitDir}`;
  const current = existsSync(target) ? await Bun.file(target).text() : "";
  const missing = [".mcp.json", ".oma/"].filter(
    (line) => !current.split("\n").some((existing) => existing.trim() === line),
  );
  if (missing.length === 0) return;
  const prefix = current === "" || current.endsWith("\n") ? current : `${current}\n`;
  await Bun.write(target, `${prefix}${missing.join("\n")}\n`);
}
