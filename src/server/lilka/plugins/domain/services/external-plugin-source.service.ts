import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

export type ParsedGitRepo = {
  owner: string;
  repo: string;
  ref?: string;
  subpath?: string;
};

export type CheckedOutRepo = {
  root: string;
  repository: string;
  resolvedRef: string;
  cleanup: () => Promise<void>;
};

@Injectable()
export class ExternalPluginSourceService {
  parseRepoInput(input: string): ParsedGitRepo {
    const trimmed = input.trim();
    if (!trimmed) throw new BadRequestException('Repository is required');

    let working = trimmed
      .replace(/^git@github\.com:/, '')
      .replace(/^https?:\/\/github\.com\//, '')
      .replace(/\.git$/, '');
    if (working.includes('?')) working = working.split('?')[0] ?? working;

    const atIndex = working.lastIndexOf('@');
    let ref: string | undefined;
    if (atIndex > working.indexOf('/')) {
      ref = working.slice(atIndex + 1) || undefined;
      working = working.slice(0, atIndex);
    }

    const segments = working.split('/').filter(Boolean);
    if (segments.length < 2) throw new BadRequestException('Repository must be in owner/repo format');
    const owner = segments[0];
    const repo = segments[1];
    const subpath = segments.length > 2 ? segments.slice(2).join('/') : undefined;
    if (!owner || !repo) throw new BadRequestException('Repository must be in owner/repo format');
    return { owner, repo, ref, subpath };
  }

  async checkout(input: string | ParsedGitRepo): Promise<CheckedOutRepo> {
    const parsed = typeof input === 'string' ? this.parseRepoInput(input) : input;
    const repository = `${parsed.owner}/${parsed.repo}`;
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-plugin-git-'));
    const repoUrl = `https://github.com/${repository}.git`;
    try {
      await this.runGit(['clone', '--depth=1', repoUrl, workspace], { timeout: 120_000 });
      let resolvedRef = 'HEAD';
      if (parsed.ref) {
        await this.runGit(['fetch', '--depth=1', 'origin', parsed.ref], { cwd: workspace, timeout: 120_000 });
        await this.runGit(['checkout', '--detach', 'FETCH_HEAD'], { cwd: workspace, timeout: 60_000 });
        const rev = await this.runGit(['rev-parse', 'HEAD'], { cwd: workspace, timeout: 10_000 });
        resolvedRef = rev.stdout.trim();
      } else {
        const rev = await this.runGit(['rev-parse', 'HEAD'], { cwd: workspace, timeout: 10_000 });
        resolvedRef = rev.stdout.trim();
      }
      const root = parsed.subpath ? this.resolveSubpath(workspace, parsed.subpath) : workspace;
      return {
        root,
        repository,
        resolvedRef,
        cleanup: () => fs.rm(workspace, { recursive: true, force: true }),
      };
    } catch (error) {
      await fs.rm(workspace, { recursive: true, force: true });
      throw error;
    }
  }

  private async runGit(args: string[], options: { cwd?: string; timeout: number }) {
    const result = await ExecHelper.execFile('git', args, options);
    if (result.exitCode !== 0)
      throw new BadRequestException(`Git ${args[0]} failed: ${(result.stderr || result.stdout || 'process exited without success').trim()}`);
    return result;
  }

  private resolveSubpath(workspace: string, subpath: string): string {
    const resolved = path.resolve(workspace, subpath);
    if (resolved !== workspace && !resolved.startsWith(`${workspace}${path.sep}`)) throw new BadRequestException('Repository subpath escapes checkout root');
    return resolved;
  }
}
