import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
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
    this.logger.setContext(PackageAdapter.name);
  }

  async exportPackage(agencyId: string): Promise<Result<string>> {
    this.logger.info(`Exporting agency ${agencyId} via adapter`);
    try {
      const pkg = await this.exportAgencyUseCase.execute(agencyId);
      return ResultHelper.ok(JSON.stringify(pkg));
    } catch (error) {
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async importPackage(
    json: string,
    _options?: { name?: string },
  ): Promise<Result<{ agencies: number; agents: number; skills: number }>> {
    this.logger.info('Importing package via adapter');
    try {
      const pkg = JSON.parse(json);
      const result = await this.importPackageUseCase.execute(pkg);
      return ResultHelper.ok({
        agencies: result.createdIds.agencies.length,
        agents: result.createdIds.agents.length,
        skills: result.createdIds.skills.length,
      });
    } catch (error) {
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async validatePackage(json: string): Promise<Result<{ valid: boolean; errors: string[] }>> {
    this.logger.info('Validating package via adapter');
    try {
      const pkg = JSON.parse(json);
      const result = await this.packageValidatorService.validate(pkg);
      return ResultHelper.ok({
        valid: result.valid,
        errors: result.errors,
      });
    } catch (error) {
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
