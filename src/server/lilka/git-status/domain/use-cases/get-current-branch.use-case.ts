import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class GetCurrentBranchUseCase {
  constructor(private readonly logger: PinoLogger) {}

  async execute(cwd: string): Promise<{ branch: string; detached: boolean }> {
    this.logger.info(`input=${JSON.stringify({ cwd })}`);
    try {
      const { stdout } = await ExecHelper.execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd,
        timeout: 5000,
      });
      const branch = stdout.trim();
      this.logger.info(`completed`);
      return { branch, detached: branch === 'HEAD' };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      return { branch: '', detached: false };
    }
  }
}
