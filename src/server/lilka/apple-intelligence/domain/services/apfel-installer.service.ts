import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

export type ApfelInstallResult = { installed: boolean; error?: string };

@Injectable()
export class ApfelInstaller {
  constructor(
    @InjectPinoLogger(ApfelInstaller.name)
    private readonly logger: PinoLogger,
  ) {}

  async ensureInstalled(): Promise<ApfelInstallResult> {
    if (await this.isInstalled()) {
      this.logger.info('apfel binary already installed');
      return { installed: true };
    }

    this.logger.info('apfel not found, attempting installation via Homebrew...');
    return this.installViaHomebrew();
  }

  private async isInstalled(): Promise<boolean> {
    try {
      const result = await ExecHelper.execFile('which', ['apfel'], { timeout: 5_000 });
      return result.exitCode === 0 && result.stdout.trim().length > 0;
    } catch {
      return false;
    }
  }

  private async installViaHomebrew(): Promise<ApfelInstallResult> {
    try {
      const brewCheck = await ExecHelper.execFile('which', ['brew'], { timeout: 5_000 });
      if (brewCheck.exitCode !== 0) {
        const error = 'Homebrew not found. Cannot install apfel automatically.';
        this.logger.warn(error);
        return { installed: false, error };
      }

      const installResult = await ExecHelper.execFile('brew', ['install', 'apfel'], { timeout: 120_000 });
      if (installResult.exitCode !== 0) {
        const error = `brew install apfel failed: ${installResult.stderr.trim()}`;
        this.logger.warn(error);
        return { installed: false, error };
      }

      this.logger.info('apfel installed successfully via Homebrew');
      return { installed: true };
    } catch (err) {
      const error = `Failed to install apfel: ${err instanceof Error ? err.message : String(err)}`;
      this.logger.warn(error);
      return { installed: false, error };
    }
  }
}
