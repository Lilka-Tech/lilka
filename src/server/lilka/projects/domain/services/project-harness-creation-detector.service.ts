import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { hasDotAgentsProjectRoot } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { HARNESS_DIRECTORY_NAME, type HarnessResourceType } from '@/server/shared/schemas/harness-git.schema';

export type ProjectHarnessDiscoveryStatus = 'absent' | 'invalid' | 'pending_review' | 'adopted' | 'declined';
export type ProjectHarnessDiscovery = {
  status: ProjectHarnessDiscoveryStatus;
  harnessPath: string;
  manifestVersion: number | null;
  originId: string | null;
  resourceCounts: Partial<Record<HarnessResourceType, number>>;
  eventCount: number;
  diagnostics: string[];
};

@Injectable()
export class ProjectHarnessCreationDetectorService {
  async inspect(canonicalProjectRoot: string): Promise<ProjectHarnessDiscovery> {
    const portablePath = join(canonicalProjectRoot, HARNESS_DIRECTORY_NAME);
    const base = {
      harnessPath: portablePath,
      manifestVersion: 1,
      originId: null,
      resourceCounts: {},
      eventCount: 0,
      diagnostics: [],
    };
    try {
      const root = await lstat(portablePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!root) return { ...base, status: 'absent', manifestVersion: null };
      if (root.isSymbolicLink()) throw new Error('The portable root cannot be a symbolic link');
      if (!root.isDirectory()) throw new Error('The portable root is not a directory');
      const hasArtifacts = await hasDotAgentsProjectRoot(portablePath);
      if (!hasArtifacts) return { ...base, status: 'absent', manifestVersion: null };
      return { ...base, status: 'pending_review', originId: null };
    } catch (error) {
      return { ...base, status: 'invalid', diagnostics: [error instanceof Error ? error.message : String(error)] };
    }
  }
}
