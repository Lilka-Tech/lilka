import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
import { HarnessFilesystemStore } from './harness-filesystem.store';

const execFileAsync = promisify(execFile);

export type HarnessGitStatus = {
  state: 'unconfigured' | 'valid' | 'dirty' | 'conflicted' | 'incompatible' | 'pending-review';
  configured: boolean;
  repositoryMode: 'project' | 'dedicated' | 'none';
  repositoryPath: string | null;
  changedPaths: string[];
  error: string | null;
};

@Injectable()
export class HarnessGitStatusService {
  constructor(private readonly filesystem: HarnessFilesystemStore) {}

  async inspect(projectRoot: string): Promise<HarnessGitStatus> {
    if (!(await this.filesystem.isConfigured(projectRoot))) return this.result('unconfigured', false, 'none', null, [], null);
    try {
      await this.filesystem.readManifest(projectRoot);
      await this.filesystem.readWorkspace(projectRoot);
    } catch (error) {
      return this.result('incompatible', true, 'none', null, [], error instanceof Error ? error.message : String(error));
    }

    const harnessRoot = this.filesystem.root(projectRoot);
    const dedicated = await access(join(harnessRoot, '.git'))
      .then(() => true)
      .catch(() => false);
    const repositoryPath = dedicated ? harnessRoot : projectRoot;
    const args = dedicated
      ? ['status', '--porcelain=v1', '--untracked-files=all']
      : ['status', '--porcelain=v1', '--untracked-files=all', '--', HARNESS_DIRECTORY_NAME];
    try {
      const { stdout } = await execFileAsync('git', args, { cwd: repositoryPath, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
      const lines = stdout.split('\n').filter(Boolean);
      const changedPaths = lines.map((line) => line.slice(3).trim()).filter(Boolean);
      const conflicted = lines.some((line) => /^(?:DD|AU|UD|UA|DU|AA|UU)/.test(line));
      return this.result(
        conflicted ? 'conflicted' : lines.length ? 'dirty' : 'valid',
        true,
        dedicated ? 'dedicated' : 'project',
        repositoryPath,
        changedPaths,
        null,
      );
    } catch (error) {
      return this.result('incompatible', true, dedicated ? 'dedicated' : 'project', repositoryPath, [], error instanceof Error ? error.message : String(error));
    }
  }

  private result(
    state: HarnessGitStatus['state'],
    configured: boolean,
    repositoryMode: HarnessGitStatus['repositoryMode'],
    repositoryPath: string | null,
    changedPaths: string[],
    error: string | null,
  ): HarnessGitStatus {
    return { state, configured, repositoryMode, repositoryPath, changedPaths, error };
  }
}
