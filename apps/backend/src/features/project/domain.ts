import type { ProjectDeliveryMode } from "../../infra/db/schema.js";

export type { ProjectDeliveryMode };

export interface ProjectRow {
  projectId: string;
  name: string;
  repoUrl: string | null;
  defaultBranch: string | null;
  deliveryMode: ProjectDeliveryMode;
  createdAt: number;
  updatedAt: number;
}

export interface CreateProjectInput {
  name: string;
  repoUrl?: string | null;
  defaultBranch?: string | null;
  deliveryMode?: ProjectDeliveryMode;
}

export interface UpdateProjectInput {
  name?: string;
  repoUrl?: string | null;
  defaultBranch?: string | null;
  deliveryMode?: ProjectDeliveryMode;
}
