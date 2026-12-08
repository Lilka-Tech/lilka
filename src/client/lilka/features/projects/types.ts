import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';

export type { ProjectWorkspaceTab } from '@/client/lilka/lib/routes';

export type ProjectHarnessAgent = {
  id: string;
  name: string;
  description?: string | null;
  type?: string;
  acpProvider?: { id: string; name: string; command: string } | null;
  executionSequence?: Array<{ type: string; id: string; name: string; command?: string; provider?: { id: string; name: string } | null }>;
  model?: { inputModalities?: string[] | null; contextWindow?: number | null } | null;
};

export type ProjectHarnessAgency = {
  id: string;
  name: string;
  description?: string | null;
  steps?: unknown[];
};

export type ProjectWithRemoteMeta = ProjectListItemResponse & {
  remoteId?: string | null;
  subprojects?: Array<{ name: string; relativePath: string }>;
};

export type ProjectScope = {
  projectId: string;
  project: ProjectWithRemoteMeta;
  linkedAgents: ProjectHarnessAgent[];
  linkedAgencies: ProjectHarnessAgency[];
  remoteId: string | null;
  isShared: boolean;
};

export interface ProjectScopedPageProps {
  projectScope?: ProjectScope | null;
}

export function filterLinkedEntities<T extends { id: string }>(entities: T[], ids: string[]): T[] {
  if (ids.length === 0) return [];
  const allowed = new Set(ids);
  return entities.filter((entity) => allowed.has(entity.id));
}

export function isSharedProject(remoteId: string | null | undefined): boolean {
  return Boolean(remoteId);
}
