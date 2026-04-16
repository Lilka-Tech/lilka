import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { PackageServiceContract } from '../../domain/contracts/package-service.contract';
import { PackageValidatorService } from '../../domain/services/package-validator.service';
import { ExportAgencyUseCase } from '../../domain/use-cases/export-agency.use-case';
import { ImportPackageUseCase } from '../../domain/use-cases/import-package.use-case';

@Injectable()
export class PackageAdapter extends PackageServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly exportAgencyUseCase: ExportAgencyUseCase,
    private readonly importPackageUseCase: ImportPackageUseCase,
    private readonly packageValidatorService: PackageValidatorService,
  ) {
    super();
  }

  async exportPackage(agencyId: string): Promise<Result<string>> {
    this.logger.info({ agencyId }, 'Exporting agency package');
    try {
      const pkg = await this.exportAgencyUseCase.execute(agencyId);
      this.logger.debug({ agencyId, size: JSON.stringify(pkg).length }, 'Agency package exported');
      return ResultHelper.ok(JSON.stringify(pkg));
    } catch (error) {
      this.logger.error({ agencyId, error: error instanceof Error ? error.message : String(error) }, 'Failed to export agency package');
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async importPackage(json: string, _options?: { name?: string }): Promise<Result<{ agencies: number; agents: number; skills: number }>> {
    this.logger.info({ length: json.length }, 'Importing package');
    try {
      const pkg = JSON.parse(json);
      const result = await this.importPackageUseCase.execute(pkg);
      this.logger.debug(
        { agencies: result.createdIds.agencies.length, agents: result.createdIds.agents.length, skills: result.createdIds.skills.length },
        'Package imported',
      );
      return ResultHelper.ok({
        agencies: result.createdIds.agencies.length,
        agents: result.createdIds.agents.length,
        skills: result.createdIds.skills.length,
      });
    } catch (error) {
      this.logger.error({ error: error instanceof Error ? error.message : String(error) }, 'Failed to import package');
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async validatePackage(json: string): Promise<Result<{ valid: boolean; errors: string[] }>> {
    this.logger.info({ length: json.length }, 'Validating package');
    try {
      const pkg = JSON.parse(json);
      const result = await this.packageValidatorService.validate(pkg);
      this.logger.debug({ valid: result.valid, errorCount: result.errors.length }, 'Package validated');
      return ResultHelper.ok({
        valid: result.valid,
        errors: result.errors,
      });
    } catch (error) {
      this.logger.error({ error: error instanceof Error ? error.message : String(error) }, 'Failed to validate package');
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
