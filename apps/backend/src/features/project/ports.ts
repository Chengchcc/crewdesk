import type { ProjectDeliveryMode, ProjectRow } from "./domain.js";

export interface CreateProjectRecord {
  projectId: string;
  name: string;
  repoUrl: string | null;
  defaultBranch: string | null;
  deliveryMode: ProjectDeliveryMode;
  createdAt: number;
}

export interface UpdateProjectRecord {
  name?: string;
  repoUrl?: string | null;
  defaultBranch?: string | null;
  deliveryMode?: ProjectDeliveryMode;
  updatedAt: number;
}

export interface ProjectPort {
  createProject(input: CreateProjectRecord): ProjectRow;
  getProject(projectId: string): ProjectRow | null;
  listProjects(): ProjectRow[];
  updateProject(projectId: string, patch: UpdateProjectRecord): ProjectRow | null;
  deleteProject(projectId: string): boolean;
}
