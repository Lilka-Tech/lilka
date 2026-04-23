import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { PackageBuilderContract } from '../contracts/package-builder.contract';
import type { LilkaPackage } from '../types/package.types';

@Injectable()
export class ExportAgencyUseCase {
  constructor(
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
