import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { GitWorkspaceKind, inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';

export interface EvalSandboxHandle {
  readonly sandboxCwd: string;
  readonly isGitWorktree: boolean;
  readonly repositoryPath: string | null;
  readonly baseSha: string | null;
  captureDiff(): Promise<{ diff: string; modifiedFiles: string[] }>;
  cleanup(): Promise<void>;
}

@Injectable()
export class EvalSandboxEnvironmentService {
  constructor(
    @Optional() private readonly worktrees?: WorktreeService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async create(input: {
    projectId: string | null;
    projectRootOverride?: string | null;
    runId: string;
    trialId: string;
    fixturesDir?: string;
    copyFixtures?: boolean;
    baseRef?: string;
  }): Promise<EvalSandboxHandle> {
    let projectRoot = input.projectRootOverride ?? null;
    if (!projectRoot && input.projectId && this.dataSource?.hasMetadata(ProjectEntity)) {
      const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: input.projectId as never });
      projectRoot = project?.localFolderPath ?? null;
    }

    let sandboxCwd: string;
    let isGitWorktree = false;
    let repositoryPath: string | null = null;
    let baseSha: string | null = null;

    const inspected = projectRoot ? await inspectGitWorkspace(projectRoot).catch(() => null) : null;
    const gitRepoPath = inspected && inspected.kind === GitWorkspaceKind.SingleRepository && inspected.repositories[0] ? inspected.repositories[0] : null;

    if (gitRepoPath && this.worktrees) {
      const created = await this.worktrees.createEphemeralEvalWorktree({
        repositoryPath: gitRepoPath,
        runId: input.runId,
        trialId: input.trialId,
        baseRef: input.baseRef,
      });
      sandboxCwd = created.worktreePath;
      isGitWorktree = true;
      repositoryPath = created.repositoryPath;
      baseSha = created.baseSha;
    } else {
      sandboxCwd = await mkdtemp(join(tmpdir(), `eval-${input.runId.slice(0, 8)}-${input.trialId.slice(0, 8)}-`));
      if (projectRoot) {
        await cp(projectRoot, sandboxCwd, {
          recursive: true,
          filter: (src) => !src.includes('/node_modules') && !src.includes('/.git/objects'),
        }).catch(() => undefined);
      }
    }

    if (input.copyFixtures !== false && input.fixturesDir) {
      await cp(input.fixturesDir, sandboxCwd, { recursive: true, force: true }).catch(() => undefined);
    }

    const worktrees = this.worktrees;
    return {
      sandboxCwd,
      isGitWorktree,
      repositoryPath,
      baseSha,
      async captureDiff() {
        if (!isGitWorktree) {
          return { diff: '', modifiedFiles: [] };
        }
        const diffResult = await ExecHelper.execFile('git', ['diff', '--no-color'], {
          cwd: sandboxCwd,
          timeout: 10_000,
          maxBuffer: 2 * 1024 * 1024,
        });
        const statusResult = await ExecHelper.execFile('git', ['status', '--porcelain'], {
          cwd: sandboxCwd,
          timeout: 10_000,
        });
        const modifiedFiles = statusResult.stdout
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => line.slice(3).trim());
        return {
          diff: diffResult.stdout ?? '',
          modifiedFiles,
        };
      },
      async cleanup() {
        if (isGitWorktree && worktrees) {
          await worktrees.removeEphemeralEvalWorktree(sandboxCwd, repositoryPath ?? undefined);
        } else {
          await rm(sandboxCwd, { recursive: true, force: true }).catch(() => undefined);
        }
      },
    };
  }
}
