import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { PackageServiceContract } from '../../domain/contracts/package-service.contract';
import { PackageExportService } from '../../domain/services/package-export.service';
import { PackageImportService } from '../../domain/services/package-import.service';
import { PackageValidatorService } from '../../domain/services/package-validator.service';

@Injectable()
export class PackageAdapter extends PackageServiceContract {
  private readonly logger = new Logger(PackageAdapter.name);

  constructor(
    private readonly packageExportService: PackageExportService,
    private readonly packageImportService: PackageImportService,
    private readonly packageValidatorService: PackageValidatorService,
  ) {
    super();
  }

  async exportPackage(agencyId: string): Promise<Result<string>> {
    this.logger.log(`Exporting agency ${agencyId} via adapter`);
    try {
      const pkg = await this.packageExportService.exportAgency(agencyId);
      return ResultHelper.ok(JSON.stringify(pkg));
    } catch (error) {
      return ResultHelper.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async importPackage(
    json: string,
    options?: { name?: string },
  ): Promise<Result<{ agencies: number; agents: number; skills: number }>> {
    this.logger.log('Importing package via adapter');
    try {
      const pkg = JSON.parse(json);
      const result = await this.packageImportService.importPackage(pkg);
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
    this.logger.log('Validating package via adapter');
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
