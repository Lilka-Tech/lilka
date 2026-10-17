import { BadRequestException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryBackendKind, MemoryStoreScopeType } from '../../domain/memory-runtime.types';
import { renderMemoryContextBundle } from '../../domain/services/memory-context.types';
import { NativeMemoryMigrationService } from '../../domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from '../../domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '../../domain/services/native-memory-store.service';
import { resolvePrivateMemoryPrincipal } from '../../domain/services/private-memory-principal';
import { BuildMemoryContextUseCase } from '../../domain/use-cases/build-memory-context.use-case';
import {
  type BuildMemoryContextInput,
  BuildMemoryContextResponseSchema,
  BuildMemoryContextSchema,
  type MemoryRuntimeTargetInput,
  NativeMemoryConflictSchema,
  NativeMemoryDeleteSchema,
  NativeMemoryInjectionResponseSchema,
  NativeMemoryInjectionSchema,
  NativeMemoryListResponseSchema,
  NativeMemoryListSchema,
  NativeMemoryMigrationPreviewSchema,
  NativeMemoryMigrationResolveSchema,
  NativeMemoryMigrationResponseSchema,
  NativeMemoryMoveSchema,
  NativeMemoryReadSchema,
  NativeMemoryRecordSchema,
  NativeMemorySearchSchema,
  NativeMemoryStatusSchema,
  type NativeMemoryTargetInput,
  NativeMemoryTargetSchema,
  NativeMemoryWriteSchema,
} from '../dtos/memory.dto';

@Router()
export class MemoryRouter {
  constructor(
    private readonly nativeStore: NativeMemoryStoreService,
    private readonly nativeProjection: NativeMemoryProjectionService,
    private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase,
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly nativeMigration: NativeMemoryMigrationService,
  ) {}

  @Query({ input: NativeMemoryListSchema, output: NativeMemoryListResponseSchema })
  async listMemories(@Input() input: z.infer<typeof NativeMemoryListSchema>) {
    return this.nativeStore.list(await this.nativeTarget(input), input);
  }

  @Query({ input: NativeMemoryReadSchema, output: NativeMemoryRecordSchema.nullable() })
  async readMemory(@Input() input: z.infer<typeof NativeMemoryReadSchema>) {
    return this.nativeStore.read(await this.nativeTarget(input, false), input.path);
  }

  @Mutation({ input: NativeMemoryWriteSchema, output: NativeMemoryRecordSchema })
  async writeMemory(@Input() input: z.infer<typeof NativeMemoryWriteSchema>) {
    return this.nativeStore.write(await this.nativeTarget(input), input);
  }

  @Mutation({ input: NativeMemoryDeleteSchema, output: NativeMemoryRecordSchema })
  async deleteMemory(@Input() input: z.infer<typeof NativeMemoryDeleteSchema>) {
    return this.nativeStore.remove(await this.nativeTarget(input), input);
  }

  @Mutation({ input: NativeMemoryMoveSchema, output: NativeMemoryRecordSchema })
  async moveMemory(@Input() input: z.infer<typeof NativeMemoryMoveSchema>) {
    return this.nativeStore.move(await this.nativeTarget(input), input);
  }

  @Query({ input: NativeMemorySearchSchema, output: NativeMemoryListResponseSchema })
  async searchMemories(@Input() input: z.infer<typeof NativeMemorySearchSchema>) {
    return this.nativeStore.search(await this.nativeTarget(input), input);
  }

  @Query({ input: NativeMemoryTargetSchema, output: NativeMemoryStatusSchema })
  async memorySyncStatus(@Input() input: NativeMemoryTargetInput) {
    return this.nativeProjection.status(await this.nativeTarget(input, false));
  }

  @Mutation({ input: NativeMemoryTargetSchema, output: NativeMemoryStatusSchema })
  async syncMemories(@Input() input: NativeMemoryTargetInput) {
    return this.nativeProjection.reconcile(await this.nativeTarget(input));
  }

  @Mutation({ input: NativeMemoryConflictSchema, output: NativeMemoryStatusSchema })
  async resolveMemoryConflict(@Input() input: z.infer<typeof NativeMemoryConflictSchema>) {
    const target = await this.nativeTarget(input);
    await this.nativeProjection.resolveConflict(target, input);
    return this.nativeProjection.status(target);
  }

  @Query({ input: NativeMemoryTargetSchema, output: NativeMemoryInjectionResponseSchema })
  async queryPrincipalInjection(@Input() input: NativeMemoryTargetInput) {
    const target = await this.nativeTarget(input, false);
    return {
      configurationConflict: await this.nativeMigration.principalConfiguration(target),
      enabled: target.project ? (target.project.injectMemoryContext ?? true) : await this.nativeStore.readInjection(target),
    };
  }

  @Mutation({ input: NativeMemoryInjectionSchema, output: NativeMemoryInjectionResponseSchema })
  async updatePrincipalInjection(@Input() input: z.infer<typeof NativeMemoryInjectionSchema>) {
    const target = await this.nativeTarget(input, false);
    if (target.project) {
      await this.projects.update(target.project.id, { injectMemoryContext: input.enabled });
    }
    await this.nativeStore.setInjection(target, input.enabled);
    return { enabled: input.enabled };
  }

  @Query({ input: NativeMemoryTargetSchema, output: NativeMemoryMigrationPreviewSchema })
  async previewMemoryMigration(@Input() input: NativeMemoryTargetInput) {
    return this.nativeMigration.preview(await this.nativeTarget(input, false));
  }

  @Mutation({ input: NativeMemoryTargetSchema, output: NativeMemoryMigrationResponseSchema })
  async migrateMemories(@Input() input: NativeMemoryTargetInput) {
    return this.nativeMigration.migrate(await this.nativeTarget(input, false));
  }

  @Mutation({ input: NativeMemoryMigrationResolveSchema, output: NativeMemoryMigrationPreviewSchema })
  async resolveMemoryMigration(@Input() input: z.infer<typeof NativeMemoryMigrationResolveSchema>) {
    return this.nativeMigration.resolve(await this.nativeTarget(input, false), input);
  }

  private async nativeTarget(input: NativeMemoryTargetInput, activate = true) {
    const target = { backend: MemoryBackendKind.OPERATIONAL, ...(await this.runtimeTarget({ backend: MemoryBackendKind.OPERATIONAL, ...input })) };
    if (target.scope.type === MemoryStoreScopeType.USER) {
      if (input.expectedPrincipal && input.expectedPrincipal !== target.scope.id) {
        throw new ConflictException('Active memory account changed; refresh before editing private memories');
      }
    }
    if (activate && (await this.nativeMigration.migrate(target)).conflicts) {
      throw new ConflictException('Legacy memory versions conflict; resolve the migration before changing native memories');
    }
    if (target.scope.type === MemoryStoreScopeType.USER) {
      const settings = await this.getUserSettings.execute();
      if (resolvePrivateMemoryPrincipal(settings) !== target.scope.id) {
        throw new ConflictException('Active memory account changed during this request');
      }
    }
    return target;
  }

  @Query({ input: BuildMemoryContextSchema, output: BuildMemoryContextResponseSchema })
  async buildMemoryContext(@Input() input: BuildMemoryContextInput) {
    const settings = await this.getUserSettings.execute();
    const principal = resolvePrivateMemoryPrincipal(settings);
    if (input.expectedPrincipal && input.expectedPrincipal !== principal) {
      throw new ConflictException('Active memory account changed; refresh the context preview');
    }
    const context = await this.buildMemoryContextUseCase.execute({ ...input, userProfileId: principal });
    if (resolvePrivateMemoryPrincipal(await this.getUserSettings.execute()) !== principal) {
      throw new ConflictException('Active memory account changed during the context preview');
    }
    return { context: renderMemoryContextBundle(context), warnings: context.warnings ?? [] };
  }

  private async runtimeTarget(input: MemoryRuntimeTargetInput) {
    if (input.scopeType === MemoryStoreScopeType.USER) {
      const settings = await this.getUserSettings.execute();
      return { scope: { type: MemoryStoreScopeType.USER, id: resolvePrivateMemoryPrincipal(settings) } as const };
    }
    if (!input.projectId) throw new BadRequestException('Project memory requires the active project id');
    const project = await this.projects.findOne({ where: { id: input.projectId as never } });
    if (!project) throw new BadRequestException('Project not found');
    return { scope: { type: MemoryStoreScopeType.PROJECT, id: input.projectId } as const, project };
  }
}
