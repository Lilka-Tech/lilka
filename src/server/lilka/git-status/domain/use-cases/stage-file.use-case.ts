import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class StageFileUseCase {
  constructor(private readonly logger: PinoLogger) {}

  async execute(cwd: string, path: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ cwd, path })}`);
    try {
      await ExecHelper.execFileAsync('git', ['add', '--', path], { cwd, timeout: 8000 });
      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      return { success: false };
    }
  }
}
