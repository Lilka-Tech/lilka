import { cp, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const MAX_FIXTURE_SNAPSHOT_BYTES = 256 * 1024;

async function snapshotFixtures(rootDir: string, currentDir = rootDir, out = new Map<string, string>()): Promise<Map<string, string>> {
  const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const abs = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await snapshotFixtures(rootDir, abs, out);
    } else if (entry.isFile()) {
      const info = await stat(abs).catch(() => null);
      if (!info || info.size > MAX_FIXTURE_SNAPSHOT_BYTES) continue;
      const content = await readFile(abs, 'utf8').catch(() => null);
      if (content !== null) out.set(relative(rootDir, abs).replaceAll('\\', '/'), content);
    }
  }
  return out;
}

function buildUnifiedFixtureDiff(relPath: string, before: string, after: string): string {
  const removed = before
    .split(/\r?\n/)
    .map((line) => `-${line}`)
    .join('\n');
  const added = after
    .split(/\r?\n/)
    .map((line) => `+${line}`)
    .join('\n');
  return `--- a/${relPath}\n+++ b/${relPath}\n${removed}\n${added}`;
}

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

    const fixtureSnapshots = new Map<string, string>();
    if (input.copyFixtures !== false && input.fixturesDir) {
      await snapshotFixtures(input.fixturesDir, input.fixturesDir, fixtureSnapshots);
      await cp(input.fixturesDir, sandboxCwd, { recursive: true, force: true }).catch(() => undefined);
    }

    const worktrees = this.worktrees;
    return {
      sandboxCwd,
      isGitWorktree,
      repositoryPath,
      baseSha,
      async captureDiff() {
        let diffText = '';
        const modifiedFiles: string[] = [];
        if (isGitWorktree) {
          const diffResult = await ExecHelper.execFile('git', ['diff', '--no-color'], {
            cwd: sandboxCwd,
            timeout: 10_000,
            maxBuffer: 2 * 1024 * 1024,
          });
          const statusResult = await ExecHelper.execFile('git', ['status', '--porcelain'], {
            cwd: sandboxCwd,
            timeout: 10_000,
          });
          diffText = diffResult.stdout ?? '';
          for (const line of statusResult.stdout
            .split('\n')
            .map((entry) => entry.trim())
            .filter(Boolean)) {
            modifiedFiles.push(line.slice(3).trim());
          }
        }
        const extraDiffs: string[] = [];
        for (const [relPath, before] of fixtureSnapshots) {
          if (diffText.includes(`diff --git a/${relPath} `)) continue;
          const after = await readFile(join(sandboxCwd, relPath), 'utf8').catch(() => null);
          if (after !== null && after !== before) {
            extraDiffs.push(buildUnifiedFixtureDiff(relPath, before, after));
            if (!modifiedFiles.includes(relPath)) modifiedFiles.push(relPath);
          }
        }
        if (extraDiffs.length > 0) {
          diffText = diffText.trim() ? `${diffText.trimEnd()}\n${extraDiffs.join('\n')}` : extraDiffs.join('\n');
        }
        return {
          diff: diffText,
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
