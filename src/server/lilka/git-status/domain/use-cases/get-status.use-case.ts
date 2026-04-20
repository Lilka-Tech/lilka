import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PinoLogger } from 'nestjs-pino';

export interface GitStatusEntry {
  path: string;
  indexStatus: string;
  workStatus: string;
  staged: boolean;
  unstaged: boolean;
}

export interface GitStatusResult {
  branch: string;
  entries: GitStatusEntry[];
}

@Injectable()
export class GetStatusUseCase {
  constructor(private readonly logger: PinoLogger) {}

  async execute(cwd: string): Promise<GitStatusResult> {
    this.logger.info(`input=${JSON.stringify({ cwd })}`);
    try {
      const [statusResult, branchResult] = await Promise.all([
        ExecHelper.execFileAsync('git', ['status', '--porcelain=v1', '-z'], { cwd, timeout: 8000 }).catch(() =>
          ExecHelper.execFileAsync('git', ['status', '--porcelain=v1'], { cwd, timeout: 8000 }),
        ),
        ExecHelper.execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeout: 5000 }).catch(() => ({ stdout: '' })),
      ]);

      const raw = statusResult.stdout.replace(/\0/g, '\n');
      const entries = this.parsePorcelain(raw);
      const branch = branchResult.stdout.trim();

      this.logger.info(`completed`);
      return { branch, entries };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      return { branch: '', entries: [] };
    }
  }

  private parsePorcelain(raw: string): GitStatusEntry[] {
    const entries: GitStatusEntry[] = [];
    const lines = raw.split('\n');
    for (const line of lines) {
      if (line.length < 3) continue;
      const indexStatus = line[0] ?? ' ';
      const workStatus = line[1] ?? ' ';
      let remainder = line.slice(3);
      if ((indexStatus === 'R' || indexStatus === 'C') && remainder.includes(' -> ')) {
        const parts = remainder.split(' -> ');
        remainder = parts[1] ?? remainder;
      }
      const path = remainder.replace(/^"(.*)"$/, '$1');
      const staged = indexStatus !== ' ' && indexStatus !== '?';
      const unstaged = workStatus !== ' ';
      entries.push({ path, indexStatus, workStatus, staged, unstaged });
    }
    return entries;
  }
}
