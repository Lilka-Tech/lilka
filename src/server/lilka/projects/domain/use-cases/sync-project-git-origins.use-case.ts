import { realpath } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { isValidGitRemoteUrl, readGitRemoteUrl } from '@/server/shared/helpers/git-origin-url.helper';
import { GitWorkspaceKind, inspectGitWorkspace, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import type { ProjectGitOrigin } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectRepository } from '../repositories/project.repository';
import { buildAutoGitOrigin, mergeProjectGitOrigins } from '../services/project-git-origins.service';

const AUTO_SYNC_TTL_MS = 5 * 60_000;

@Injectable()
export class SyncProjectGitOriginsUseCase {
  private readonly lastSyncedAt = new Map<string, { root: string; syncedAt: number }>();

  constructor(
    @InjectPinoLogger(SyncProjectGitOriginsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(projectId: string, options?: { fresh?: boolean }): Promise<ProjectGitOrigin[]> {
    const fresh = options?.fresh ?? true;
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    if (!project.localFolderPath?.trim()) {
      return project.gitOrigins ?? [];
    }

    if (isHomeProjectPath(project.localFolderPath)) {
      return project.gitOrigins ?? [];
    }

    let projectRoot: string;
    try {
      projectRoot = await realpath(project.localFolderPath.trim());
    } catch {
      return project.gitOrigins ?? [];
    }

    const cached = this.lastSyncedAt.get(projectId);
    if (!fresh && cached && cached.root === projectRoot && Date.now() - cached.syncedAt < AUTO_SYNC_TTL_MS) {
      return project.gitOrigins ?? [];
    }

    const inspection = await inspectGitWorkspace(projectRoot, { fresh });
    if (inspection.kind === GitWorkspaceKind.Home || inspection.repositories.length === 0) {
      this.lastSyncedAt.set(projectId, { root: projectRoot, syncedAt: Date.now() });
      return project.gitOrigins ?? [];
    }

    const existing = project.gitOrigins ?? [];
    const autoOrigins: ProjectGitOrigin[] = [];

    for (const repositoryPath of inspection.repositories) {
      const remoteUrl = await readGitRemoteUrl(repositoryPath);
      if (!remoteUrl || !isValidGitRemoteUrl(remoteUrl)) continue;

      let defaultBranch: string | null = null;
      const { stdout, exitCode } = await ExecHelper.execFile('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: repositoryPath,
        timeout: 5000,
      });
      if (exitCode === 0) {
        const branch = stdout.trim();
        defaultBranch = branch && branch !== 'HEAD' ? branch : null;
      }

      autoOrigins.push(
        buildAutoGitOrigin({
          projectId,
          projectRoot: inspection.root,
          repositoryPath,
          remoteUrl,
          defaultBranch,
          existing,
        }),
      );
    }

    const merged = mergeProjectGitOrigins(existing, autoOrigins);
    if (!isDeepStrictEqual(existing, merged)) {
      await this.projectRepository.update(projectId, { gitOrigins: merged });
      this.logger.info(`Synced ${merged.length} git origin(s) for project ${projectId}`);
    }
    this.lastSyncedAt.set(projectId, { root: projectRoot, syncedAt: Date.now() });
    return merged;
  }
}
