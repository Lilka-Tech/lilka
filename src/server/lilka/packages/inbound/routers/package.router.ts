import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { PackageValidatorService } from '../../domain/services/package-validator.service';
import type { LilkaPackage } from '../../domain/types/package.types';
import { ExportAgencyUseCase } from '../../domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from '../../domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from '../../domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from '../../domain/use-cases/import-package.use-case';
import {
  MutationImportPackageInput,
  MutationImportPackageOutput,
  MutationValidatePackageInput,
  MutationValidatePackageOutput,
  QueryExportInput,
  type QueryExportInputType,
  QueryExportOutput,
} from '../dtos/package.dto';

function normalizeExportInput(input: QueryExportInputType): { id: string; semver: string | undefined } {
  if (typeof input === 'string') return { id: input, semver: undefined };
  return { id: input.id, semver: input.semver };
}

@Router()
export class PackageRouter {
  constructor(
    @InjectPinoLogger(PackageRouter.name)
    private readonly logger: PinoLogger,
    private readonly exportAgencyUseCase: ExportAgencyUseCase,
    private readonly exportAgentUseCase: ExportAgentUseCase,
    private readonly exportSkillUseCase: ExportSkillUseCase,
    private readonly importPackageUseCase: ImportPackageUseCase,
    private readonly validatorService: PackageValidatorService,
  ) {}

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportAgency(@Input() input: QueryExportInputType): Promise<LilkaPackage> {
    const { id, semver } = normalizeExportInput(input);
    this.logger.info({ id, semver }, 'Exporting agency package');

    return await this.exportAgencyUseCase.execute(id, semver);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportAgent(@Input() input: QueryExportInputType): Promise<LilkaPackage> {
    const { id, semver } = normalizeExportInput(input);
    this.logger.info({ id, semver }, 'Exporting agent package');

    return await this.exportAgentUseCase.execute(id, semver);
  }

  @Query({ input: QueryExportInput, output: QueryExportOutput })
  async exportSkill(@Input() input: QueryExportInputType): Promise<LilkaPackage> {
    const { id, semver } = normalizeExportInput(input);
    this.logger.info({ id, semver }, 'Exporting skill package');

    return await this.exportSkillUseCase.execute(id, semver);
  }

  @Mutation({
    input: MutationImportPackageInput,
    output: MutationImportPackageOutput,
  })
  async importPackage(@Input() data: LilkaPackage) {
    this.logger.info({ type: data.type }, 'Importing package');

    return await this.importPackageUseCase.execute(data);
  }

  @Mutation({
    input: MutationValidatePackageInput,
    output: MutationValidatePackageOutput,
  })
  async validatePackage(@Input() data: LilkaPackage) {
    this.logger.info({ type: data.type }, 'Validating package');

    return await this.validatorService.validate(data);
  }
}
