import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MemoryEntryEntity } from './domain/entities/memory-entry.entity';
import { MemoryProfileEntity } from './domain/entities/memory-profile.entity';
import { MemoryScopeSettingEntity } from './domain/entities/memory-scope-setting.entity';
import { MemoryRepository } from './domain/repositories/memory.repository';
import { MemoryContextService } from './domain/services/memory-context.service';
import { BuildMemoryContextUseCase } from './domain/use-cases/build-memory-context.use-case';
import { CreateMemoryUseCase } from './domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from './domain/use-cases/query-memories.use-case';
import { QueryMemoryProfilesUseCase } from './domain/use-cases/query-memory-profiles.use-case';
import { QueryMemoryScopeSettingsUseCase } from './domain/use-cases/query-memory-scope-settings.use-case';
import { UpdateMemoryUseCase } from './domain/use-cases/update-memory.use-case';
import { UpdateMemoryScopeSettingUseCase } from './domain/use-cases/update-memory-scope-setting.use-case';
import { UpsertMemoryProfileUseCase } from './domain/use-cases/upsert-memory-profile.use-case';
import { MemoryRouter } from './inbound/routers/memory.router';

@Module({
  imports: [TypeOrmModule.forFeature([MemoryEntryEntity, MemoryProfileEntity, MemoryScopeSettingEntity])],
  providers: [
    MemoryRouter,
    MemoryRepository,
    MemoryContextService,
    QueryMemoryScopeSettingsUseCase,
    UpdateMemoryScopeSettingUseCase,
    QueryMemoryProfilesUseCase,
    UpsertMemoryProfileUseCase,
    QueryMemoriesUseCase,
    CreateMemoryUseCase,
    UpdateMemoryUseCase,
    BuildMemoryContextUseCase,
  ],
  exports: [
    MemoryRepository,
    BuildMemoryContextUseCase,
    CreateMemoryUseCase,
    UpdateMemoryUseCase,
    QueryMemoriesUseCase,
    QueryMemoryProfilesUseCase,
    UpsertMemoryProfileUseCase,
  ],
})
export class MemoriesModule {}
