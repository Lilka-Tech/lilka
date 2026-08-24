import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DiffParserService } from '@/server/lilka/conversation-changes/domain/services/diff-parser.service';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TextDiffService } from './text-diff.service';

const GIT_TIMEOUT_MS = 8_000;

@Injectable()
export class ProjectPathDiffService {
  constructor(
    private readonly git: WorkspaceGitService,
    private readonly diffParser: DiffParserService,
    private readonly textDiff: TextDiffService,
  ) {}

  async query(input: { absolutePath: string; normalizedPath: string }) {
    const resolved = await this.resolveRepositoryFile(input);
    const repositoryRoot = resolved.repositoryRoot;
    const repositoryRelativePath = resolved.repositoryRelativePath;
    const tracked = await this.isTracked(repositoryRoot, repositoryRelativePath);

    let patch = await this.runGit(repositoryRoot, ['diff', '--unified=3', 'HEAD', '--', repositoryRelativePath]);
    let source: 'working-tree' | 'index' | 'head-history' | 'untracked' | 'baseline' = 'working-tree';

    if (!patch.trim()) {
      patch = await this.runGit(repositoryRoot, ['diff', '--unified=3', '--cached', 'HEAD', '--', repositoryRelativePath]);
      source = 'index';
    }

    if (!patch.trim() && !tracked) {
      patch = await this.diffUntracked(repositoryRoot, resolved.absolutePath, repositoryRelativePath);
      source = 'untracked';
    }

    if (!patch.trim() && tracked) {
      patch = await this.runGit(repositoryRoot, ['diff', '--unified=3', 'HEAD~1', 'HEAD', '--', repositoryRelativePath]);
      source = 'head-history';
    }

    if (!patch.trim()) {
      return {
        normalizedPath: input.normalizedPath,
        repositoryRelativePath,
        source: 'baseline' as const,
        changes: [
          {
            path: input.normalizedPath,
            workspaceRelativePath: input.normalizedPath,
            repositoryRelativePath: repositoryRelativePath === '.' ? '.' : repositoryRelativePath,
            status: 'modified' as const,
            hunks: this.textDiff.generateAddHunks(resolved.content),
          },
        ],
      };
    }

    const changes = this.pickPathChanges(this.diffParser.parse(patch), input.normalizedPath, repositoryRelativePath);
    return {
      normalizedPath: input.normalizedPath,
      repositoryRelativePath,
      source,
      changes,
    };
  }

  async readRepositoryFile(input: { absolutePath: string; normalizedPath: string }) {
    return this.resolveRepositoryFile(input);
  }

  async writeRepositoryFile(input: { absolutePath: string; normalizedPath: string; content: string }) {
    const resolved = await this.resolveRepositoryFile(input);
    await writeFile(resolved.absolutePath, input.content, 'utf8');
    return { absolutePath: resolved.absolutePath };
  }

  private async resolveRepositoryFile(input: { absolutePath: string; normalizedPath: string }) {
    const candidates = new Set<string>([input.absolutePath]);
    let repositoryRoot: string | null = null;
    let repositoryRelativePath = normalizeRelativePath(input.normalizedPath);

    try {
      repositoryRoot = await this.git.canonicalRepositoryPath(input.absolutePath);
      const relativeFromAbsolute = normalizeRelativePath(relative(repositoryRoot, input.absolutePath));
      if (relativeFromAbsolute && relativeFromAbsolute !== '.') {
        repositoryRelativePath = relativeFromAbsolute;
      }
      candidates.add(join(repositoryRoot, repositoryRelativePath));
      candidates.add(join(repositoryRoot, input.normalizedPath));
    } catch {
      /* projeto pode não ser um repositório git — ainda tentamos caminhos diretos */
    }

    for (const candidate of candidates) {
      try {
        const content = await readFile(candidate, 'utf8');
        return {
          content,
          absolutePath: candidate,
          repositoryRoot: repositoryRoot ?? dirname(candidate),
          repositoryRelativePath,
        };
      } catch {
        continue;
      }
    }

    throw new Error(`Arquivo "${input.normalizedPath}" não encontrado no repositório integrado.`);
  }

  private pickPathChanges(changes: FileChangeEntry[], normalizedPath: string, repositoryRelativePath: string): FileChangeEntry[] {
    const matches = changes.filter(
      (change) =>
        change.path === repositoryRelativePath ||
        change.path === normalizedPath ||
        change.path.endsWith(`/${normalizedPath}`) ||
        normalizedPath.endsWith(change.path),
    );
    if (matches.length) {
      return matches.map((change) => ({
        ...change,
        path: normalizedPath,
        workspaceRelativePath: normalizedPath,
        repositoryRelativePath: change.repositoryRelativePath ?? '.',
      }));
    }
    return changes.length
      ? [
          {
            ...changes[0],
            path: normalizedPath,
            workspaceRelativePath: normalizedPath,
          },
        ]
      : [];
  }

  private async isTracked(repositoryRoot: string, repositoryRelativePath: string): Promise<boolean> {
    const result = await ExecHelper.execFile('git', ['ls-files', '--error-unmatch', '--', repositoryRelativePath], {
      cwd: repositoryRoot,
      timeout: GIT_TIMEOUT_MS,
    });
    return result.exitCode === 0;
  }

  private async diffUntracked(repositoryRoot: string, absolutePath: string, repositoryRelativePath: string): Promise<string> {
    const result = await ExecHelper.execFile('git', ['diff', '--no-index', '--unified=3', '--', '/dev/null', absolutePath], {
      cwd: repositoryRoot,
      timeout: GIT_TIMEOUT_MS,
    });
    if (result.exitCode !== 0 && result.exitCode !== 1) {
      throw new Error(result.stderr || result.stdout || `Git exited with code ${result.exitCode}`);
    }
    return result.stdout.replace(/^diff --git a\/dev\/null b\/(.+)$/m, `diff --git a/${repositoryRelativePath} b/${repositoryRelativePath}`);
  }

  private async runGit(repositoryRoot: string, args: string[]): Promise<string> {
    const result = await ExecHelper.execFile('git', args, {
      cwd: repositoryRoot,
      timeout: GIT_TIMEOUT_MS,
    });
    if (result.exitCode !== 0 && result.exitCode !== 1) {
      throw new Error(result.stderr || result.stdout || `Git exited with code ${result.exitCode}`);
    }
    return result.stdout;
  }
}

function normalizeRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || '.';
}
