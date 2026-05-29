import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { PackageBuilderContract } from '../contracts/package-builder.contract';

@Injectable()
export class ExportAgencyUseCase {
  constructor(
    @InjectPinoLogger(ExportAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly packageBuilder: PackageBuilderContract,
  ) {}

  async execute(id: string, semver = '1.0.0'): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    try {
      const result = await this.packageBuilder.buildAgencyPackage(id, semver);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
