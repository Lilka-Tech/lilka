import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { PackageValidatorService } from '../../domain/services/package-validator.service';
import { ExportAgencyUseCase } from '../../domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from '../../domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from '../../domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from '../../domain/use-cases/import-package.use-case';
import {
  type LilkaPackage,
  MutationImportPackageInput,
  MutationImportPackageOutput,
  MutationValidatePackageInput,
  MutationValidatePackageOutput,
  QueryExportInput,
  QueryExportOutput,
} from '../../domain/dtos/package.dto';
import { PackageFormatter } from '../formatters/package.formatter';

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

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportAgency(@Input() id: string) {
    const pkg = await this.exportAgencyUseCase.execute(id);
    return this.packageFormatter.toExportOutput(pkg);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportAgent(@Input() id: string) {
    const pkg = await this.exportAgentUseCase.execute(id);
    return this.packageFormatter.toExportOutput(pkg);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportSkill(@Input() id: string) {
    const pkg = await this.exportSkillUseCase.execute(id);
    return this.packageFormatter.toExportOutput(pkg);
  }

  @Mutation({ input: MutationImportPackageInput, output: MutationImportPackageOutput })
  async importPackage(@Input() data: LilkaPackage) {
    const result = await this.importPackageUseCase.execute(data);
    return this.packageFormatter.toImportOutput(result);
  }

  @Mutation({ input: MutationValidatePackageInput, output: MutationValidatePackageOutput })
  async validatePackage(@Input() data: LilkaPackage) {
    const result = await this.validatorService.validate(data);
    return this.packageFormatter.toValidateOutput(result);
  }
}
