import { access, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { HarnessRepositoryMode } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { harnessGit } from './harness-native-filesystem';

export type HarnessGitStatus = {
  state: 'unconfigured' | 'valid' | 'dirty' | 'conflicted' | 'incompatible' | 'pending-review';
  configured: boolean;
  /**
   * How the harness is versioned in Git:
   * - `dedicated`: the harness root is its own repository (dedicated external repo,
   *   or an embedded `.lilka` initialised as an independent control repository).
   * - `project`: the harness is versioned inside the enclosing project repository.
   */
  repositoryMode: 'project' | 'dedicated' | 'none';
  /**
   * The resolved harness *location* model, independent of Git ownership:
   * - `dedicated`: `project.harnessRepositoryPath` is set (external repo).
   * - `project`: embedded `<localFolderPath>/.lilka`.
   * `null` when the harness is not configured.
   */
  harnessMode: HarnessRepositoryMode | null;
  /** Exact Harness root containing manifest.yaml/resources/events, configured or not. */
  harnessPath: string;
  repositoryPath: string | null;
  changedPaths: string[];
  error: string | null;
};

@Injectable()
export class HarnessGitStatusService {
  constructor(private readonly filesystem: HarnessFilesystemStore) {}

  /**
   * Inspect the Git status of a harness root.
   *
   * @param harnessRoot Absolute harness root (the `.lilka` folder or the dedicated repository).
   * @param mode Whether the harness is embedded in the project workspace (`project`)
   *   or lives in a dedicated external repository (`dedicated`).
   */
  async inspect(harnessRoot: string, mode: HarnessRepositoryMode): Promise<HarnessGitStatus> {
    const root = this.filesystem.root(harnessRoot);
    if (!(await this.filesystem.isConfigured(harnessRoot))) return this.result('unconfigured', false, 'none', mode, root, null, [], null);
    try {
      await this.filesystem.readManifest(harnessRoot);
      await this.filesystem.readWorkspace(harnessRoot);
    } catch (error) {
      return this.result('incompatible', true, 'none', mode, root, null, [], error instanceof Error ? error.message : String(error));
    }

    // The harness root owns its own Git history when it is a dedicated repository
    // or when the embedded `.lilka` folder was initialised as an independent repo
    // (composite multi-repo workspaces). Otherwise it is versioned inside the
    // enclosing project repository and we scope `git status` to the harness folder.
    const ownsGit = await access(join(root, '.git'))
      .then(() => true)
      .catch(() => false);
    const dedicated = mode === 'dedicated' || ownsGit;

    if (dedicated) {
      return this.statusFor(root, ['status', '--porcelain=v1', '--untracked-files=all'], 'dedicated', mode, root, root);
    }

    // Embedded: resolve the enclosing repository's toplevel and scope the status
    // to the harness folder relative to that toplevel, rather than assuming the
    // parent directory is the repository root.
    let toplevel: string;
    try {
      const stdout = await harnessGit(root, ['rev-parse', '--show-toplevel']);
      // `--show-toplevel` returns a canonical path; canonicalise the harness root
      // too so the relative pathspec is correct even when the root traverses
      // symlinked ancestors (e.g. macOS /var -> /private/var).
      toplevel = await realpath(stdout.trim());
    } catch (error) {
      return this.result('incompatible', true, 'project', mode, root, join(root, '..'), [], error instanceof Error ? error.message : String(error));
    }
    const canonicalRoot = await realpath(root).catch(() => root);
    const pathspec = relative(toplevel, canonicalRoot).replaceAll('\\', '/') || '.';
    if (pathspec === '..' || pathspec.startsWith('../') || isAbsolute(pathspec)) {
      return this.result('incompatible', true, 'project', mode, root, null, [], 'Git worktree is outside the configured Harness ancestry.');
    }
    return this.statusFor(toplevel, ['status', '--porcelain=v1', '--untracked-files=all', '--', pathspec], 'project', mode, root, toplevel);
  }

  private async statusFor(
    cwd: string,
    args: string[],
    repositoryMode: 'project' | 'dedicated',
    harnessMode: HarnessRepositoryMode,
    harnessPath: string,
    repositoryPath: string,
  ): Promise<HarnessGitStatus> {
    try {
      const stdout = await harnessGit(cwd, args);
      const lines = stdout.split('\n').filter(Boolean);
      const changedPaths = lines.map((line) => line.slice(3).trim()).filter(Boolean);
      const conflicted = lines.some((line) => /^(?:DD|AU|UD|UA|DU|AA|UU)/.test(line));
      return this.result(
        conflicted ? 'conflicted' : lines.length ? 'dirty' : 'valid',
        true,
        repositoryMode,
        harnessMode,
        harnessPath,
        repositoryPath,
        changedPaths,
        null,
      );
    } catch (error) {
      return this.result(
        'incompatible',
        true,
        repositoryMode,
        harnessMode,
        harnessPath,
        repositoryPath,
        [],
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  private result(
    state: HarnessGitStatus['state'],
    configured: boolean,
    repositoryMode: HarnessGitStatus['repositoryMode'],
    harnessMode: HarnessRepositoryMode | null,
    harnessPath: string,
    repositoryPath: string | null,
    changedPaths: string[],
    error: string | null,
  ): HarnessGitStatus {
    return { state, configured, repositoryMode, harnessMode, harnessPath, repositoryPath, changedPaths, error };
  }
}
