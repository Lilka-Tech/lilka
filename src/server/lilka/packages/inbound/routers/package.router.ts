import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { PackageExportService } from '../../domain/services/package-export.service';
import { PackageImportService } from '../../domain/services/package-import.service';
import { PackageValidatorService } from '../../domain/services/package-validator.service';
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
    @Inject(PackageExportService) private readonly exportService: PackageExportService,
    @Inject(PackageImportService) private readonly importService: PackageImportService,
    @Inject(PackageValidatorService) private readonly validatorService: PackageValidatorService,
    private readonly packageFormatter: PackageFormatter,
  ) {}

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportAgency(@Input() id: string) {
    const pkg = await this.exportService.exportAgency(id);
    return this.packageFormatter.toExportOutput(pkg);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportAgent(@Input() id: string) {
    const pkg = await this.exportService.exportAgent(id);
    return this.packageFormatter.toExportOutput(pkg);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportSkill(@Input() id: string) {
    const pkg = await this.exportService.exportSkill(id);
    return this.packageFormatter.toExportOutput(pkg);
  }

  @Mutation({ input: MutationImportPackageInput, output: MutationImportPackageOutput })
  async importPackage(@Input() data: LilkaPackage) {
    const result = await this.importService.importPackage(data);
    return this.packageFormatter.toImportOutput(result);
  }

  @Mutation({ input: MutationValidatePackageInput, output: MutationValidatePackageOutput })
  async validatePackage(@Input() data: LilkaPackage) {
    const result = await this.validatorService.validate(data);
    return this.packageFormatter.toValidateOutput(result);
  }
}
