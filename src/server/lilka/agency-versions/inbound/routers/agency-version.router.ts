import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  AgencyVersionDto,
  type CreateAgencyVersionInput,
  type DiffAgencyVersionsInput,
  type GetAgencyVersionByIdInput,
  type ListAgencyVersionsInput,
  type RevertAgencyVersionInput,
} from '@/server/lilka/agency-versions/domain/dtos/agency-version.dto';
import { AgencyVersionResponseDto } from '@/server/lilka/agency-versions/inbound/response-dtos/agency-version.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { CreateVersionUseCase } from '../../domain/use-cases/create-version.use-case';
import { DiffVersionsUseCase } from '../../domain/use-cases/diff-versions.use-case';
import { QueryVersionByIdUseCase } from '../../domain/use-cases/query-version-by-id.use-case';
import { QueryVersionsByAgencyUseCase } from '../../domain/use-cases/query-versions-by-agency.use-case';
import { RevertToVersionUseCase } from '../../domain/use-cases/revert-to-version.use-case';
import { AgencyVersionFormatter } from '../formatters/agency-version.formatter';

@Router({ alias: 'agencyVersionRouter' })
export class AgencyVersionRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryVersionsByAgencyUseCase: QueryVersionsByAgencyUseCase,
    private readonly queryVersionByIdUseCase: QueryVersionByIdUseCase,
    private readonly createVersionUseCase: CreateVersionUseCase,
    private readonly revertToVersionUseCase: RevertToVersionUseCase,
    private readonly diffVersionsUseCase: DiffVersionsUseCase,
    private readonly formatter: AgencyVersionFormatter,
    @Inject(DomainErrorMapper) private readonly domainErrorMapper: DomainErrorMapper,
  ) {}

  @Query({
    input: AgencyVersionDto.ListByAgencyInput,
    output: AgencyVersionResponseDto.QueryVersionsByAgencyOutput,
  })
  async queryVersionsByAgency(@Input() data: ListAgencyVersionsInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const versions = await this.queryVersionsByAgencyUseCase.execute(data.agencyId);
      const result = this.formatter.toListResponse(versions);
      this.logger.info(`completed count=${result.length}`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: AgencyVersionDto.GetByIdInput,
    output: AgencyVersionResponseDto.QueryVersionByIdOutput,
  })
  async queryVersionById(@Input() data: GetAgencyVersionByIdInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const version = await this.queryVersionByIdUseCase.execute(data.id);
      if (!version) {
        this.logger.info('completed (not found)');
        return null;
      }
      const isCurrent = await this.isCurrentVersion(version.agencyId, version.id);
      const result = this.formatter.toDetailResponse(version, isCurrent);
      this.logger.info('completed');
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: AgencyVersionDto.CreateInput,
    output: AgencyVersionResponseDto.MutationCreateVersionOutput,
  })
  async createVersion(@Input() data: CreateAgencyVersionInput) {
    this.logger.info(`input=${JSON.stringify({ agencyId: data.agencyId, versionLabel: data.versionLabel })}`);
    try {
      const version = await this.domainErrorMapper.runMapped(() => this.createVersionUseCase.execute(data));
      const result = this.formatter.toItemResponse(version, true);
      this.logger.info(`completed id=${result.id}`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: AgencyVersionDto.RevertInput,
    output: AgencyVersionResponseDto.MutationRevertToVersionOutput,
  })
  async revertToVersion(@Input() data: RevertAgencyVersionInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const version = await this.domainErrorMapper.runMapped(() => this.revertToVersionUseCase.execute(data.versionId));
      const isCurrent = await this.isCurrentVersion(version.agencyId, version.id);
      const result = this.formatter.toItemResponse(version, isCurrent);
      this.logger.info('completed');
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: AgencyVersionDto.DiffInput,
    output: AgencyVersionResponseDto.QueryDiffVersionsOutput,
  })
  async diffVersions(@Input() data: DiffAgencyVersionsInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.diffVersionsUseCase.execute(data.fromVersionId, data.toVersionId);
      this.logger.info('completed');
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  private async isCurrentVersion(agencyId: string, versionId: string): Promise<boolean> {
    const all = await this.queryVersionsByAgencyUseCase.execute(agencyId);
    return all.length > 0 && all[0]?.id === versionId;
  }
}
