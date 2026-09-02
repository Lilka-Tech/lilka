import { execFile } from 'node:child_process';
import { access, realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import type { HarnessRepositoryMode } from './harness-location-resolver.service';

const execFileAsync = promisify(execFile);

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
    if (!(await this.filesystem.isConfigured(harnessRoot))) return this.result('unconfigured', false, 'none', null, null, [], null);
    try {
      await this.filesystem.readManifest(harnessRoot);
      await this.filesystem.readWorkspace(harnessRoot);
    } catch (error) {
      return this.result('incompatible', true, 'none', mode, null, [], error instanceof Error ? error.message : String(error));
    }

    const root = this.filesystem.root(harnessRoot);
    // The harness root owns its own Git history when it is a dedicated repository
    // or when the embedded `.lilka` folder was initialised as an independent repo
    // (composite multi-repo workspaces). Otherwise it is versioned inside the
    // enclosing project repository and we scope `git status` to the harness folder.
    const ownsGit = await access(join(root, '.git'))
      .then(() => true)
      .catch(() => false);
    const dedicated = mode === 'dedicated' || ownsGit;

    if (dedicated) {
      return this.statusFor(root, ['status', '--porcelain=v1', '--untracked-files=all'], 'dedicated', mode, root);
    }

    // Embedded: resolve the enclosing repository's toplevel and scope the status
    // to the harness folder relative to that toplevel, rather than assuming the
    // parent directory is the repository root.
    let toplevel: string;
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 });
      // `--show-toplevel` returns a canonical path; canonicalise the harness root
      // too so the relative pathspec is correct even when the root traverses
      // symlinked ancestors (e.g. macOS /var -> /private/var).
      toplevel = await realpath(stdout.trim());
    } catch (error) {
      return this.result('incompatible', true, 'project', mode, join(root, '..'), [], error instanceof Error ? error.message : String(error));
    }
    const canonicalRoot = await realpath(root).catch(() => root);
    const pathspec = relative(toplevel, canonicalRoot).replaceAll('\\', '/') || '.';
    return this.statusFor(toplevel, ['status', '--porcelain=v1', '--untracked-files=all', '--', pathspec], 'project', mode, toplevel);
  }

  private async statusFor(
    cwd: string,
    args: string[],
    repositoryMode: 'project' | 'dedicated',
    harnessMode: HarnessRepositoryMode,
    repositoryPath: string,
  ): Promise<HarnessGitStatus> {
    try {
      const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
      const lines = stdout.split('\n').filter(Boolean);
      const changedPaths = lines.map((line) => line.slice(3).trim()).filter(Boolean);
      const conflicted = lines.some((line) => /^(?:DD|AU|UD|UA|DU|AA|UU)/.test(line));
      return this.result(conflicted ? 'conflicted' : lines.length ? 'dirty' : 'valid', true, repositoryMode, harnessMode, repositoryPath, changedPaths, null);
    } catch (error) {
      return this.result('incompatible', true, repositoryMode, harnessMode, repositoryPath, [], error instanceof Error ? error.message : String(error));
    }
  }

  private result(
    state: HarnessGitStatus['state'],
    configured: boolean,
    repositoryMode: HarnessGitStatus['repositoryMode'],
    harnessMode: HarnessRepositoryMode | null,
    repositoryPath: string | null,
    changedPaths: string[],
    error: string | null,
  ): HarnessGitStatus {
    return { state, configured, repositoryMode, harnessMode, repositoryPath, changedPaths, error };
  }
}
