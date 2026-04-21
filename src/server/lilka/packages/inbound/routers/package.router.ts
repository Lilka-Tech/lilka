import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { type LilkaPackage, MutationImportPackageInput, MutationValidatePackageInput, QueryExportInput } from '../../domain/dtos/package.dto';
import { PackageValidatorService } from '../../domain/services/package-validator.service';
import { ExportAgencyUseCase } from '../../domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from '../../domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from '../../domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from '../../domain/use-cases/import-package.use-case';
import { PackageFormatter } from '../formatters/package.formatter';
import { PackageResponseDto } from '../response-dtos/package.response-dto';

function normalizeExportInput(input: string | { id: string; semver?: string }): { id: string; semver: string | undefined } {
  if (typeof input === 'string') return { id: input, semver: undefined };
  return { id: input.id, semver: input.semver };
}

@Router({ alias: 'packageRouter' })
export class PackageRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly exportAgencyUseCase: ExportAgencyUseCase,
    private readonly exportAgentUseCase: ExportAgentUseCase,
    private readonly exportSkillUseCase: ExportSkillUseCase,
    private readonly importPackageUseCase: ImportPackageUseCase,
    @Inject(PackageValidatorService) private readonly validatorService: PackageValidatorService,
    private readonly packageFormatter: PackageFormatter,
  ) {}

  @Query({ input: QueryExportInput, output: PackageResponseDto.QueryExportResponse })
  async exportAgency(@Input() input: string | { id: string; semver?: string }) {
    const { id, semver } = normalizeExportInput(input);
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    try {
      const pkg = await this.exportAgencyUseCase.execute(id, semver);
      const result = this.packageFormatter.toPackageExportResponse(pkg);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ input: QueryExportInput, output: PackageResponseDto.QueryExportResponse })
  async exportAgent(@Input() input: string | { id: string; semver?: string }) {
    const { id, semver } = normalizeExportInput(input);
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    try {
      const pkg = await this.exportAgentUseCase.execute(id, semver);
      const result = this.packageFormatter.toPackageExportResponse(pkg);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ input: QueryExportInput, output: PackageResponseDto.QueryExportResponse })
  async exportSkill(@Input() input: string | { id: string; semver?: string }) {
    const { id, semver } = normalizeExportInput(input);
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    try {
      const pkg = await this.exportSkillUseCase.execute(id, semver);
      const result = this.packageFormatter.toPackageExportResponse(pkg);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationImportPackageInput,
    output: PackageResponseDto.MutationImportPackageResponse,
  })
  async importPackage(@Input() data: LilkaPackage) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.importPackageUseCase.execute(data);
      const response = this.packageFormatter.toPackageImportResponse(result);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationValidatePackageInput,
    output: PackageResponseDto.MutationValidatePackageResponse,
  })
  async validatePackage(@Input() data: LilkaPackage) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.validatorService.validate(data);
      const response = this.packageFormatter.toPackageValidateResponse(result);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
