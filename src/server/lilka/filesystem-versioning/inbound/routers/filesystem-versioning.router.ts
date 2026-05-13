import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { FilesystemVersioningEntity } from '../../domain/entities/filesystem-versioning.entity';
import { CreateVersioningUseCase } from '../../domain/use-cases/create-versioning.use-case';
import { QueryFilesystemVersioningByIdUseCase } from '../../domain/use-cases/query-filesystem-versioning-by-id.use-case';
import { QueryFilesystemVersioningsUseCase } from '../../domain/use-cases/query-filesystem-versionings.use-case';
import {
  CreateVersioningInput,
  CreateVersioningSchema,
  GetVersionInput,
  GetVersionSchema,
  ListVersionsInput,
  ListVersionsSchema,
  VersioningListResponseSchema,
  VersioningResponseSchema,
} from '../dtos/filesystem-versioning.dto';

@Router({ alias: 'filesystemVersioning' })
export class FilesystemVersioningRouter {
  constructor(
    private readonly createVersioningUseCase: CreateVersioningUseCase,
    private readonly queryFilesystemVersioningsUseCase: QueryFilesystemVersioningsUseCase,
    private readonly queryFilesystemVersioningByIdUseCase: QueryFilesystemVersioningByIdUseCase,
  ) {}

  @Mutation({
    input: CreateVersioningSchema,
    output: VersioningResponseSchema,
  })
  async createVersion(@Input() input: CreateVersioningInput) {
    return this.createVersioningUseCase.execute(input as Partial<FilesystemVersioningEntity>);
  }

  @Query({
    input: ListVersionsSchema,
    output: VersioningListResponseSchema,
  })
  async listVersions(@Input() input: ListVersionsInput) {
    return this.queryFilesystemVersioningsUseCase.execute(input);
  }

  @Query({
    input: GetVersionSchema,
    output: VersioningResponseSchema,
  })
  async getVersion(@Input() input: GetVersionInput) {
    return this.queryFilesystemVersioningByIdUseCase.execute(input.id);
  }
}
