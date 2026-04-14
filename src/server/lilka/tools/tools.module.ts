import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpFetchContract } from './domain/contracts/http-fetch.contract';
import { ToolRegistryContract } from './domain/contracts/tool-registry.contract';
import { ToolServiceContract } from './domain/contracts/tool-service.contract';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolGroupEntity } from './domain/entities/tool-group.entity';
import { ToolsRepository } from './domain/repositories/tools.repository';
import { GitValidationService } from './domain/services/git-validation.service';
import { HttpValidationService } from './domain/services/http-validation.service';
import { ToolService } from './domain/services/tool.service';
import { ToolDiscoveryService } from './domain/services/tool-discovery.service';
import { ToolGroupService } from './domain/services/tool-group.service';
import { WorkspaceToolDispatcher } from './domain/services/workspace-tool-dispatcher.service';
import { ToolFormatter } from './inbound/formatters/tool.formatter';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolGroupRouter } from './inbound/routers/tool-group.router';
import { BashAdapter } from './outbound/adapters/bash.adapter';
import { HttpFetchAdapter } from './outbound/adapters/http-fetch.adapter';
import { ToolAdapter } from './outbound/adapters/tool.adapter';
import { ToolRegistryAdapter } from './outbound/adapters/tool.registry.adapter';
import { ToolsSeed } from './outbound/seed/tool.seed';
import { ToolGroupsSeed } from './outbound/seed/tool-groups.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/seed/workspace-tools-permissions.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ToolEntity, ToolGroupEntity])],
  providers: [
    ToolsRepository,
    ToolRouter,
    ToolGroupRouter,
    ToolFormatter,
    ToolService,
    ToolGroupService,
    ToolAdapter,
    ToolRegistryAdapter,
    GitValidationService,
    HttpValidationService,
    BashAdapter,
    HttpFetchAdapter,
    {
      provide: HttpFetchContract,
      useExisting: HttpFetchAdapter,
    },
    {
      provide: ToolRegistryContract,
      useExisting: ToolRegistryAdapter,
    },
    WorkspaceToolDispatcher,
    ToolDiscoveryService,
    ToolsSeed,
    ToolGroupsSeed,
    WorkspaceToolsPermissionsSeed,
    {
      provide: ToolServiceContract,
      useClass: ToolAdapter,
    },
  ],
  exports: [
    ToolService,
    ToolGroupService,
    ToolRegistryAdapter,
    ToolRegistryContract,
    ToolDiscoveryService,
    ToolServiceContract,
  ],
})
export class ToolsModule {}
