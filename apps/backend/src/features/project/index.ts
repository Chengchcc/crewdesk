export { sqliteProjectAdapter } from "./adapter-sqlite.js";
export type { ProjectDeliveryMode, ProjectRow } from "./domain.js";
export { projectRoutes } from "./http.js";
export type { ProjectPort } from "./ports.js";
export {
  createProjectService,
  ProjectNotFoundError,
  type ProjectService,
  ValidationError,
} from "./service.js";
export {
  applyGitIdentity,
  bootstrapLocalRepoIfEmpty,
  ensureMirror,
  excludeGeneratedFiles,
  localRepoPathOf,
  resolveGitIdentity,
  type WorktreeProject,
} from "./worktree.js";
