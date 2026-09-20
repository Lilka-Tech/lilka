import { BadRequestException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { throwResourceDeletionError } from '@/server/shared/trpc/resource-deletion-error';
import { CreateAgencySchema } from '../../domain/dtos/agency.dto';
import { AgencyEntity } from '../../domain/entities/agency.entity';
import { CopyAgencyToProjectUseCase } from '../../domain/use-cases/copy-agency-to-project.use-case';
import { CreateAgencyUseCase } from '../../domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '../../domain/use-cases/delete-agency.use-case';
import { ImportMarketplacePackageUseCase } from '../../domain/use-cases/import-marketplace-package.use-case';
import { PublishAgencyCloudArtifactUseCase } from '../../domain/use-cases/publish-agency-cloud-artifact.use-case';
import { QueryAgenciesUseCase } from '../../domain/use-cases/query-agencies.use-case';
import { QueryAgenciesByIdsUseCase } from '../../domain/use-cases/query-agencies-by-ids.use-case';
import { QueryAgencyByIdUseCase } from '../../domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '../../domain/use-cases/update-agency.use-case';
import type {
  CopyAgencyToProjectInput,
  CreateAgencyInput,
  DeleteAgencyInput,
  DeleteAgencyResponse,
  ImportMarketplacePackageInput,
  PublishAgencyCloudArtifactInput,
  PublishAgencyCloudArtifactResponse,
  QueryAgenciesByIdsInput,
  QueryAgenciesByProjectInput,
  QueryAgencyByIdInput,
  UpdateAgencyInput,
} from '../dtos/agency.dto';
import {
  AgencyListResponseSchema,
  AgencyResponseSchema,
  CopyAgencyToProjectSchema,
  DeleteAgencyResponseSchema,
  DeleteAgencySchema,
  ImportMarketplacePackageInputSchema,
  ImportMarketplacePackageOutputSchema,
  PublishAgencyCloudArtifactResponseSchema,
  PublishAgencyCloudArtifactSchema,
  QueryAgenciesByIdsSchema,
  QueryAgenciesByProjectSchema,
  QueryAgencyByIdSchema,
  UpdateAgencySchema,
} from '../dtos/agency.dto';

@Router()
export class AgencyRouter {
  constructor(
    @InjectPinoLogger(AgencyRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly queryAgenciesByIdsUseCase: QueryAgenciesByIdsUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly deleteAgencyUseCase: DeleteAgencyUseCase,
    private readonly importMarketplacePackageUseCase: ImportMarketplacePackageUseCase,
    private readonly copyAgencyToProjectUseCase: CopyAgencyToProjectUseCase,
    private readonly publishAgencyCloudArtifactUseCase: PublishAgencyCloudArtifactUseCase,
  ) {}

  @Query({
    output: AgencyListResponseSchema,
  })
  async queryAgencies(): Promise<AgencyEntity[]> {
    this.logger.info('Querying agencies');

    const agencies = await this.queryAgenciesUseCase.execute();

    // Behavior-owned agencies (marker set) are managed in the Behaviors hub and hidden from Workshop.
    return agencies.filter((agency) => !agency.behaviorKey);
  }

  @Query({
    input: QueryAgenciesByProjectSchema,
    output: AgencyListResponseSchema,
  })
  async queryAgenciesByProject(@Input() data: QueryAgenciesByProjectInput): Promise<AgencyEntity[]> {
    this.logger.info(`Querying agencies for project ${data.projectId}`);

    const agencies = await this.queryAgenciesUseCase.execute(data.projectId);

    // Behavior-owned agencies (marker set) are managed in the Behaviors hub and hidden from Workshop.
    return agencies.filter((agency) => !agency.behaviorKey);
  }

  @Query({
    input: QueryAgencyByIdSchema,
    output: AgencyResponseSchema,
  })
  async queryAgencyById(@Input() data: QueryAgencyByIdInput): Promise<AgencyEntity> {
    this.logger.info(`Querying agency with id ${data.id}`);

    return await this.queryAgencyByIdUseCase.execute(data.id);
  }

  @Query({
    input: QueryAgenciesByIdsSchema,
    output: AgencyListResponseSchema,
  })
  async queryAgenciesByIds(@Input() data: QueryAgenciesByIdsInput): Promise<AgencyEntity[]> {
    this.logger.info(`Querying ${data.ids.length} agencies by ids`);

    const agencies = await this.queryAgenciesByIdsUseCase.execute(data.ids);

    // Behavior-owned agencies (marker set) are managed in the Behaviors hub and hidden from Workshop.
    return agencies.filter((agency) => !agency.behaviorKey);
  }

  @Mutation({
    input: CreateAgencySchema,
    output: AgencyResponseSchema,
  })
  async createAgency(@Input() data: CreateAgencyInput): Promise<AgencyEntity> {
    this.logger.info(`Creating agency with name ${data.name}`);

    return await this.createAgencyUseCase.execute(data).catch(throwDomainError);
  }

  @Mutation({
    input: UpdateAgencySchema,
    output: AgencyResponseSchema,
  })
  async updateAgency(@Input() data: UpdateAgencyInput): Promise<AgencyEntity> {
    this.logger.info(`Updating agency with id ${data.id}`);

    const existing = await this.queryAgencyByIdUseCase.execute(data.id).catch(() => null);
    if (existing?.behaviorKey) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'This agency is managed in the Behaviors hub' });
    }

    return await this.updateAgencyUseCase.execute(data.id, data).catch(throwDomainError);
  }

  @Mutation({
    input: DeleteAgencySchema,
    output: DeleteAgencyResponseSchema,
  })
  async deleteAgency(@Input() data: DeleteAgencyInput): Promise<DeleteAgencyResponse> {
    this.logger.info(`Deleting agency with id ${data.id}`);

    try {
      await this.deleteAgencyUseCase.execute(data.id);
      return { success: true };
    } catch (error) {
      throwResourceDeletionError(error);
    }
  }

  @Mutation({
    input: CopyAgencyToProjectSchema,
    output: AgencyResponseSchema,
  })
  async copyAgencyToProject(@Input() data: CopyAgencyToProjectInput): Promise<AgencyEntity> {
    this.logger.info(`Copying agency ${data.agencyId} to project ${data.targetProjectId}`);

    return await this.copyAgencyToProjectUseCase.execute(data.agencyId, data.targetProjectId);
  }

  @Mutation({
    input: ImportMarketplacePackageInputSchema,
    output: ImportMarketplacePackageOutputSchema,
  })
  async importMarketplacePackage(@Input() data: ImportMarketplacePackageInput) {
    this.logger.info('Importing marketplace package');
    try {
      return await this.importMarketplacePackageUseCase.execute(data);
    } catch (error) {
      if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
      throw error;
    }
  }

  @Mutation({
    input: PublishAgencyCloudArtifactSchema,
    output: PublishAgencyCloudArtifactResponseSchema,
  })
  async publishAgencyCloudArtifact(@Input() data: PublishAgencyCloudArtifactInput): Promise<PublishAgencyCloudArtifactResponse> {
    this.logger.info(`Publishing agency ${data.agencyId} to Lilka Cloud`);
    try {
      return await this.publishAgencyCloudArtifactUseCase.execute({
        agencyId: data.agencyId,
        auth: { accessToken: data.accessToken, tenantId: data.tenantId },
        sourceVersion: data.sourceVersion,
        secrets: data.secrets,
        allowHosts: data.allowHosts,
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
      throw error;
    }
  }
}
