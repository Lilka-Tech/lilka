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

@Router({ alias: 'packageRouter' })
export class PackageRouter {
  constructor(
    @Inject(PackageExportService) private readonly exportService: PackageExportService,
    @Inject(PackageImportService) private readonly importService: PackageImportService,
    @Inject(PackageValidatorService) private readonly validatorService: PackageValidatorService,
  ) {}

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  exportAgency(@Input() id: string) {
    return this.exportService.exportAgency(id);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  exportAgent(@Input() id: string) {
    return this.exportService.exportAgent(id);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  exportSkill(@Input() id: string) {
    return this.exportService.exportSkill(id);
  }

  @Mutation({ input: MutationImportPackageInput, output: MutationImportPackageOutput })
  importPackage(@Input() data: LilkaPackage) {
    return this.importService.importPackage(data);
  }

  @Mutation({ input: MutationValidatePackageInput, output: MutationValidatePackageOutput })
  validatePackage(@Input() data: LilkaPackage) {
    return this.validatorService.validate(data);
  }
}
