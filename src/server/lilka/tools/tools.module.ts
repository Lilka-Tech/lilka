import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@/server/shared/common/http.module';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { HttpFetchContract } from './domain/contracts/http-fetch.contract';
import { ToolRegistryContract } from './domain/contracts/tool-registry.contract';
import { ToolServiceContract } from './domain/contracts/tool-service.contract';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolGroupEntity } from './domain/entities/tool-group.entity';
import { ToolRepository } from './domain/repositories/tool.repository';
import { GitValidationService } from './domain/services/git-validation.service';
import { HttpValidationService } from './domain/services/http-validation.service';
import { ToolDiscoveryService } from './domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from './domain/services/workspace-tool-dispatcher.service';
import { CreateToolUseCase } from './domain/use-cases/create-tool.use-case';
import { CreateToolGroupUseCase } from './domain/use-cases/create-tool-group.use-case';
import { DeleteToolUseCase } from './domain/use-cases/delete-tool.use-case';
import { FindToolGroupBySlugUseCase } from './domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolByIdUseCase } from './domain/use-cases/query-tool-by-id.use-case';
import { QueryToolGroupsUseCase } from './domain/use-cases/query-tool-groups.use-case';
import { QueryToolsUseCase } from './domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from './domain/use-cases/update-tool.use-case';
import { ToolFormatter } from './inbound/formatters/tool.formatter';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolGroupRouter } from './inbound/routers/tool-group.router';
import { BashAdapter } from './outbound/adapters/bash.adapter';
import { DiscoveryToolSetBuilder } from './outbound/adapters/discovery-tool-set.builder';
import { HttpFetchAdapter } from './outbound/adapters/http-fetch.adapter';
import { ToolAdapter } from './outbound/adapters/tool.adapter';
import { ToolRegistryAdapter } from './outbound/adapters/tool-registry.adapter';
import { DirToolsProvider } from './outbound/registry/tools/file-system-tools/dir.config';
import { FileOpsToolsProvider } from './outbound/registry/tools/file-system-tools/file-ops.config';
import { FileReadToolsProvider } from './outbound/registry/tools/file-system-tools/file-read.config';
import { FileWriteToolsProvider } from './outbound/registry/tools/file-system-tools/file-write.config';
import { HttpToolsProvider } from './outbound/registry/tools/general-tools/http.tool';
import { GitToolsProvider } from './outbound/registry/tools/git-tools/git.tool';
import { GitBranchToolsProvider } from './outbound/registry/tools/git-tools/git-branch.config';
import { GitCoreToolsProvider } from './outbound/registry/tools/git-tools/git-core.config';
import { GitRemoteToolsProvider } from './outbound/registry/tools/git-tools/git-remote.config';
import { GitStashToolsProvider } from './outbound/registry/tools/git-tools/git-stash.config';
import { GitTagToolsProvider } from './outbound/registry/tools/git-tools/git-tag.config';
import { ToolsSeed } from './outbound/seed/tool.seed';
import { ToolGroupsSeed } from './outbound/seed/tool-groups.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/seed/workspace-tools-permissions.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ToolEntity, ToolGroupEntity]), FilesystemModule, HttpModule],
  providers: [
    ToolRepository,
    ToolRouter,
    ToolGroupRouter,
    ToolFormatter,
    QueryToolsUseCase,
    QueryToolByIdUseCase,
    CreateToolUseCase,
    UpdateToolUseCase,
    DeleteToolUseCase,
    QueryToolGroupsUseCase,
    FindToolGroupBySlugUseCase,
    CreateToolGroupUseCase,
    ToolAdapter,
    ToolRegistryAdapter,
    GitValidationService,
    HttpValidationService,
    BashAdapter,
    ToolRepository,
    HttpFetchAdapter,
    {
      provide: HttpFetchContract,
      useExisting: HttpFetchAdapter,
    },
    {
      provide: ToolRegistryContract,
      useExisting: ToolRegistryAdapter,
    },
    HttpToolsProvider,
    DirToolsProvider,
    FileOpsToolsProvider,
    FileReadToolsProvider,
    FileWriteToolsProvider,
    GitCoreToolsProvider,
    GitBranchToolsProvider,
    GitRemoteToolsProvider,
    GitStashToolsProvider,
    GitTagToolsProvider,
    GitToolsProvider,
    WorkspaceToolDispatcher,
    ToolDiscoveryService,
    DiscoveryToolSetBuilder,
    ToolsSeed,
    ToolGroupsSeed,
    WorkspaceToolsPermissionsSeed,
    {
      provide: ToolServiceContract,
      useClass: ToolAdapter,
    },
  ],
  exports: [
    QueryToolsUseCase,
    QueryToolByIdUseCase,
    CreateToolUseCase,
    UpdateToolUseCase,
    DeleteToolUseCase,
    QueryToolGroupsUseCase,
    FindToolGroupBySlugUseCase,
    CreateToolGroupUseCase,
    ToolRegistryAdapter,
    ToolRegistryContract,
    ToolDiscoveryService,
    DiscoveryToolSetBuilder,
    ToolServiceContract,
    BashAdapter,
    ToolRepository,
  ],
})
export class ToolsModule {}
