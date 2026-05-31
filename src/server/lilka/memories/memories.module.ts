import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { McpsModule } from '../mcps/mcps.module';
import { MemoryStrategiesModule } from '../memory-strategies/memory-strategies.module';
import { MemoryEntryEntity } from './domain/entities/memory-entry.entity';
import { MemoryScopeSettingEntity } from './domain/entities/memory-scope-setting.entity';
import { MemoryRepository } from './domain/repositories/memory.repository';
import { MemoryContextService } from './domain/services/memory-context.service';
import { BuildMemoryContextUseCase } from './domain/use-cases/build-memory-context.use-case';
import { CreateMemoryUseCase } from './domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from './domain/use-cases/query-memories.use-case';
import { QueryMemoryScopeSettingsUseCase } from './domain/use-cases/query-memory-scope-settings.use-case';
import { UpdateMemoryUseCase } from './domain/use-cases/update-memory.use-case';
import { UpdateMemoryScopeSettingUseCase } from './domain/use-cases/update-memory-scope-setting.use-case';
import { MemoryRouter } from './inbound/routers/memory.router';

@Module({
  imports: [TypeOrmModule.forFeature([MemoryEntryEntity, MemoryScopeSettingEntity]), MemoryStrategiesModule, McpsModule],
  providers: [
    MemoryRouter,
    MemoryRepository,
    MemoryContextService,
    QueryMemoryScopeSettingsUseCase,
    UpdateMemoryScopeSettingUseCase,
    QueryMemoriesUseCase,
    CreateMemoryUseCase,
    UpdateMemoryUseCase,
    BuildMemoryContextUseCase,
  ],
  exports: [MemoryRepository, BuildMemoryContextUseCase, CreateMemoryUseCase, UpdateMemoryUseCase],
})
export class MemoriesModule {}
