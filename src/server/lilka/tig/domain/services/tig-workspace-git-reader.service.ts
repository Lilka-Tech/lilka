import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const TIMEOUT_MS = 30_000;

/** Read-only Git inspection used by TIG change views. It never mutates refs, index or files. */
@Injectable()
export class TigWorkspaceGitReaderService {
  async canonicalRepositoryPath(path: string): Promise<string> {
    const result = await ExecHelper.execFile('git', ['rev-parse', '--show-toplevel'], { cwd: path, timeout: TIMEOUT_MS });
    if (result.exitCode !== 0) throw new Error(result.stderr || `Não foi possível localizar o repositório de ${path}.`);
    return result.stdout.trim();
  }

  async diffIncludingUntracked(workspacePath: string, baseSha: string): Promise<string> {
    const tracked = await this.git(workspacePath, ['diff', '--unified=3', baseSha]);
    const listed = await this.git(workspacePath, ['ls-files', '-z', '--others', '--exclude-standard']);
    const patches = [tracked];
    for (const path of listed.split('\0').filter(Boolean)) {
      const result = await ExecHelper.execFile('git', ['diff', '--no-index', '--unified=3', '--', '/dev/null', join(workspacePath, path)], {
        cwd: workspacePath, timeout: TIMEOUT_MS,
      });
      if (result.exitCode !== 0 && result.exitCode !== 1) throw new Error(result.stderr || `Git diff falhou para ${path}.`);
      patches.push(result.stdout.replace(/^diff --git a\/dev\/null b\/(.+)$/m, `diff --git a/${path} b/${path}`));
    }
    return patches.filter(Boolean).join('\n');
  }

  private async git(cwd: string, args: string[]): Promise<string> {
    const result = await ExecHelper.execFile('git', args, { cwd, timeout: TIMEOUT_MS });
    if (result.exitCode !== 0) throw new Error(result.stderr || `Git ${args[0]} falhou.`);
    return result.stdout;
  }
}
