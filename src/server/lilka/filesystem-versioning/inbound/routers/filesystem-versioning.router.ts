import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { FilesystemVersioningEntity } from '../../domain/entities/filesystem-versioning.entity';
import { CreateVersioningUseCase } from '../../domain/use-cases/create-versioning.use-case';
import { QueryFilesystemVersioningByIdUseCase } from '../../domain/use-cases/query-filesystem-versioning-by-id.use-case';
import { QueryFilesystemVersioningsUseCase } from '../../domain/use-cases/query-filesystem-versionings.use-case';
import type { CreateVersioningInput, GetVersionInput, ListVersionsInput } from '../dtos/filesystem-versioning.dto';
import {
  CreateVersioningSchema,
  GetVersionSchema,
  ListVersionsSchema,
  VersioningListResponseSchema,
  VersioningResponseSchema,
} from '../dtos/filesystem-versioning.dto';

@Router()
export class FilesystemVersioningRouter {
  constructor(
    @InjectPinoLogger(FilesystemVersioningRouter.name)
    private readonly logger: PinoLogger,
    private readonly createVersioningUseCase: CreateVersioningUseCase,
    private readonly queryFilesystemVersioningsUseCase: QueryFilesystemVersioningsUseCase,
    private readonly queryFilesystemVersioningByIdUseCase: QueryFilesystemVersioningByIdUseCase,
  ) {}

  @Mutation({
    input: CreateVersioningSchema,
    output: VersioningResponseSchema,
  })
  async createVersion(@Input() input: CreateVersioningInput): Promise<FilesystemVersioningEntity> {
    this.logger.info(`Creating filesystem version with operation ${input.operation}`);

    return this.createVersioningUseCase.execute(input as Partial<FilesystemVersioningEntity>);
  }

  @Query({
    input: ListVersionsSchema,
    output: VersioningListResponseSchema,
  })
  async listVersions(@Input() input: ListVersionsInput): Promise<FilesystemVersioningEntity[]> {
    this.logger.info(`Listing filesystem versions with filters ${JSON.stringify(input ?? {})}`);

    return this.queryFilesystemVersioningsUseCase.execute(input ?? {});
  }

  @Query({
    input: GetVersionSchema,
    output: VersioningResponseSchema,
  })
  async getVersion(@Input() input: GetVersionInput): Promise<FilesystemVersioningEntity> {
    this.logger.info(`Querying filesystem version with id ${input.id}`);

    return this.queryFilesystemVersioningByIdUseCase.execute(input.id);
  }
}
