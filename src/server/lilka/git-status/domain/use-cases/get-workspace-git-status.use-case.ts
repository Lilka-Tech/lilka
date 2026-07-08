import { Injectable } from '@nestjs/common';
import { PathHelper } from '@server/shared/helpers/path.helper';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { discoverGitRepositories } from '../../outbound/helpers/git-repo-discovery.helper';
import { prefixGitPaths, prefixGitStatusEntries } from '../../outbound/helpers/git-workspace-status.helper';
import { GitServiceContract } from '../contracts/git-service.contract';
import type { GitStatusEntity } from '../entities/git-status.entity';

@Injectable()
export class GetWorkspaceGitStatusUseCase {
  constructor(
    @InjectPinoLogger(GetWorkspaceGitStatusUseCase.name)
    private readonly logger: PinoLogger,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { cwd: string; includeIgnoredPaths?: boolean }): Promise<Omit<GitStatusEntity, 'id' | 'cwd'>> {
    this.logger.info(`Getting workspace git status for ${data.cwd}`);

    const workspaceRoot = await PathHelper.resolveCwd(data.cwd);
    const includeIgnoredPaths = data.includeIgnoredPaths ?? true;
    const repoRoots = await discoverGitRepositories(workspaceRoot);
    if (repoRoots.length === 0) {
      return {
        branch: '',
        detached: false,
        root: workspaceRoot,
        entries: [],
        ignoredPaths: [],
      };
    }

    const snapshots = await Promise.all(
      repoRoots.map(async (repoRoot) => {
        try {
          const snapshot = await this.gitService.getGitStatus(repoRoot, { includeIgnoredPaths });
          return { repoRoot, snapshot };
        } catch (error) {
          this.logger.warn(`Skipped git status for ${repoRoot}: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      }),
    );

    const validSnapshots = snapshots.filter((snapshot): snapshot is { repoRoot: string; snapshot: GitStatusEntity } => snapshot !== null);
    if (validSnapshots.length === 0) {
      return {
        branch: '',
        detached: false,
        root: workspaceRoot,
        entries: [],
        ignoredPaths: [],
      };
    }

    const entries = validSnapshots.flatMap(({ repoRoot, snapshot }) => prefixGitStatusEntries(workspaceRoot, repoRoot, snapshot.entries));
    const ignoredPaths = validSnapshots.flatMap(({ repoRoot, snapshot }) => prefixGitPaths(workspaceRoot, repoRoot, snapshot.ignoredPaths));
    const primary = validSnapshots[0].snapshot;

    return {
      branch: primary.branch,
      detached: primary.detached,
      root: workspaceRoot,
      entries,
      ignoredPaths: [...new Set(ignoredPaths)],
    };
  }
}
