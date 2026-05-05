import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class UnstageFileUseCase {
  constructor(private readonly logger: PinoLogger) {}

  async execute(cwd: string, path: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ cwd, path })}`);
    try {
      const result = await ExecHelper.execFile('git', ['restore', '--staged', '--', path], { cwd, timeout: 8000 });
      if (result.exitCode !== null && result.exitCode !== 0) {
        throw new Error(`Git exited with code ${result.exitCode}: ${result.stderr || result.stdout}`);
      }
      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      return { success: false };
    }
  }
}
