import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type LilkaPackage,
  MutationImportPackageInput,
  MutationValidatePackageInput,
  QueryExportInput,
} from '../../domain/dtos/package.dto';
import { PackageValidatorService } from '../../domain/services/package-validator.service';
import { ExportAgencyUseCase } from '../../domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from '../../domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from '../../domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from '../../domain/use-cases/import-package.use-case';
import { PackageFormatter } from '../formatters/package.formatter';
import { PackageResponseDto } from '../response-dtos/package.response-dto';

@Router({ alias: 'packageRouter' })
export class PackageRouter {
  constructor(
    private readonly exportAgencyUseCase: ExportAgencyUseCase,
    private readonly exportAgentUseCase: ExportAgentUseCase,
    private readonly exportSkillUseCase: ExportSkillUseCase,
    private readonly importPackageUseCase: ImportPackageUseCase,
    private readonly validatorService: PackageValidatorService,
    private readonly packageFormatter: PackageFormatter,
  ) {}

  @Query({ input: QueryExportInput, output: PackageResponseDto.QueryExportResponse })
  async exportAgency(@Input() id: string) {
    const pkg = await this.exportAgencyUseCase.execute(id);
    return this.packageFormatter.toPackageExportResponse(pkg);
  }

  @Query({ input: QueryExportInput, output: PackageResponseDto.QueryExportResponse })
  async exportAgent(@Input() id: string) {
    const pkg = await this.exportAgentUseCase.execute(id);
    return this.packageFormatter.toPackageExportResponse(pkg);
  }

  @Query({ input: QueryExportInput, output: PackageResponseDto.QueryExportResponse })
  async exportSkill(@Input() id: string) {
    const pkg = await this.exportSkillUseCase.execute(id);
    return this.packageFormatter.toPackageExportResponse(pkg);
  }

  @Mutation({
    input: MutationImportPackageInput,
    output: PackageResponseDto.MutationImportPackageResponse,
  })
  async importPackage(@Input() data: LilkaPackage) {
    const result = await this.importPackageUseCase.execute(data);
    return this.packageFormatter.toPackageImportResponse(result);
  }

  @Mutation({
    input: MutationValidatePackageInput,
    output: PackageResponseDto.MutationValidatePackageResponse,
  })
  async validatePackage(@Input() data: LilkaPackage) {
    const result = await this.validatorService.validate(data);
    return this.packageFormatter.toPackageValidateResponse(result);
  }
}
