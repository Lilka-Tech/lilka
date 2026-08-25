import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ProjectGitOrigin } from '@/server/shared/schemas/project-snapshot.schema';
import {
  buildStableGitOriginRef,
  normalizeGitRemoteUrlForComparison,
  sanitizeGitRemoteUrl,
} from '@/server/shared/helpers/git-origin-url.helper';

export function sanitizeProjectGitOrigins(origins: ProjectGitOrigin[]): ProjectGitOrigin[] {
  return origins.map((origin) => ({
    ...origin,
    remoteUrl: sanitizeGitRemoteUrl(origin.remoteUrl),
  }));
}

export function mergeProjectGitOrigins(existing: ProjectGitOrigin[], incoming: ProjectGitOrigin[]): ProjectGitOrigin[] {
  const manual = existing.filter((origin) => origin.source === 'manual');
  const auto = incoming.filter((origin) => origin.source === 'auto');
  const manualUrls = new Set(manual.map((origin) => normalizeGitRemoteUrlForComparison(origin.remoteUrl)));
  const merged = [...manual];
  for (const origin of auto) {
    if (manualUrls.has(normalizeGitRemoteUrlForComparison(origin.remoteUrl))) continue;
    merged.push(origin);
  }
  return merged.slice(0, 32);
}

export function createManualGitOrigin(input: { name: string; remoteUrl: string; defaultBranch?: string | null }): ProjectGitOrigin {
  return {
    ref: `git-origin:${randomUUID()}`,
    name: input.name.trim(),
    remoteUrl: sanitizeGitRemoteUrl(input.remoteUrl),
    defaultBranch: input.defaultBranch?.trim() || null,
    source: 'manual',
    repositoryRelativePath: null,
  };
}

export function buildAutoGitOrigin(params: {
  projectId: string;
  projectRoot: string;
  repositoryPath: string;
  remoteUrl: string;
  defaultBranch: string | null;
  existing?: ProjectGitOrigin[];
}): ProjectGitOrigin {
  const repositoryRelativePath = path.relative(params.projectRoot, params.repositoryPath) || path.basename(params.repositoryPath);
  const key = repositoryRelativePath || path.basename(params.repositoryPath);
  const existing = params.existing?.find(
    (origin) =>
      origin.source === 'auto' &&
      (origin.repositoryRelativePath === repositoryRelativePath ||
        normalizeGitRemoteUrlForComparison(origin.remoteUrl) === normalizeGitRemoteUrlForComparison(params.remoteUrl)),
  );
  return {
    ref: existing?.ref ?? buildStableGitOriginRef(params.projectId, key),
    name: path.basename(params.repositoryPath),
    remoteUrl: sanitizeGitRemoteUrl(params.remoteUrl),
    defaultBranch: params.defaultBranch,
    source: 'auto',
    repositoryRelativePath,
  };
}

export function snapshotGitOrigins(origins: ProjectGitOrigin[] | null | undefined): ProjectGitOrigin[] {
  return sanitizeProjectGitOrigins(origins ?? []);
}
