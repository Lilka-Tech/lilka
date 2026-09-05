import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { MemoryContextService } from './domain/services/memory-context.service';
import { MemoryMcpToolPolicyService } from './domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from './domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from './domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from './domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from './domain/services/scoped-memory-mcp-gateway.service';
import { BuildMemoryContextUseCase } from './domain/use-cases/build-memory-context.use-case';
import { MemoryCurationWriteEntity } from './domain/entities/memory-curation-write.entity';
import { MemoryCurationAuditService } from './domain/services/memory-curation-audit.service';
import { MemoryCurationSchemaMigrationSeed } from './outbound/seed/memory-curation-schema-migration.seed';
import { MemoryRouter } from './inbound/routers/memory.router';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectEntity, TaskEntity, MemoryCurationWriteEntity]), UserSettingsModule],
  providers: [
    MemoryRouter,
    MemoryContextService,
    MemoryRuntimeCatalogService,
    MemoryRuntimeInstallService,
    MemoryMcpToolPolicyService,
    MemoryStorePathService,
    ScopedMemoryMcpGateway,
    BuildMemoryContextUseCase,
    MemoryCurationAuditService,
    MemoryCurationSchemaMigrationSeed,
  ],
  exports: [BuildMemoryContextUseCase, MemoryRuntimeCatalogService, MemoryRuntimeInstallService, MemoryMcpToolPolicyService, MemoryStorePathService, ScopedMemoryMcpGateway, MemoryCurationAuditService],
})
export class MemoriesModule {}
