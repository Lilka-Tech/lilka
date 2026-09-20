import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ApfelInstaller } from './apfel-installer.service';
import { ApfelProcessManager } from './apfel-process-manager.service';

@Injectable()
export class ApfelAvailabilityService {
  constructor(
    @InjectPinoLogger(ApfelAvailabilityService.name)
    private readonly logger: PinoLogger,
    private readonly installer: ApfelInstaller,
    private readonly processManager: ApfelProcessManager,
  ) {}

  async isAvailable(): Promise<boolean> {
    if (process.platform !== 'darwin') {
      this.logger.info('Apple Intelligence not available: not running on macOS');
      return false;
    }

    const installResult = await this.installer.ensureInstalled();
    if (!installResult.installed) {
      this.logger.warn(`Apple Intelligence not available: ${installResult.error}`);
      return false;
    }

    const started = await this.processManager.start();
    if (!started) {
      this.logger.warn('Apple Intelligence not available: apfel server failed to start');
      return false;
    }

    this.logger.info('Apple Intelligence is available and running');
    return true;
  }
}
