import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { BrowseSessionsModule } from '../browse-sessions/browse-sessions.module';
import { DapModule } from '../dap/dap.module';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { LspModule } from '../lsp/lsp.module';
import { McpsModule } from '../mcps/mcps.module';
import { TerminalModule } from '../terminal/terminal.module';
import { ToolCallPermissionEntity } from '../tool-call-permissions/domain/entities/tool-call-permission.entity';
import { BashExecutionPort } from './domain/contracts/bash-execution.port';
import { HttpFetchContract } from './domain/contracts/http-fetch.contract';
import { McpToolClientContract } from './domain/contracts/mcp-tool-client.contract';
import { ToolRegistryContract } from './domain/contracts/tool-registry.contract';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolGroupEntity } from './domain/entities/tool-group.entity';
import { ToolRepository } from './domain/repositories/tool.repository';
import { BackgroundProcessRegistry } from './domain/services/background-process-registry.service';
import { CapabilityCatalogService } from './domain/services/capability-catalog.service';
import { CapabilityPermissionPolicyService } from './domain/services/capability-permission-policy.service';
import { GitValidationService } from './domain/services/git-validation.service';
import { HttpValidationService } from './domain/services/http-validation.service';
import { OfficeConversionService } from './domain/services/office-conversion.service';
import { ToolDiscoveryService } from './domain/services/tool-discovery.service';
import { TranscriptionService } from './domain/services/transcription.service';
import { WorkspaceToolDispatcher } from './domain/services/workspace-tool-dispatcher.service';
import { CreateToolUseCase } from './domain/use-cases/create-tool.use-case';
import { CreateToolGroupUseCase } from './domain/use-cases/create-tool-group.use-case';
import { DeleteToolUseCase } from './domain/use-cases/delete-tool.use-case';
import { FindToolGroupBySlugUseCase } from './domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolByIdUseCase } from './domain/use-cases/query-tool-by-id.use-case';
import { QueryToolGroupsUseCase } from './domain/use-cases/query-tool-groups.use-case';
import { QueryToolsUseCase } from './domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from './domain/use-cases/update-tool.use-case';
import { OfficeRouter } from './inbound/routers/office.router';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolGroupRouter } from './inbound/routers/tool-group.router';
import { BashAdapter } from './outbound/adapters/bash.adapter';
import { DiscoveryToolSetBuilder } from './outbound/adapters/discovery-tool-set.builder';
import { HttpFetchAdapter } from './outbound/adapters/http-fetch.adapter';
import { McpToolClientAdapter } from './outbound/adapters/mcp-tool-client.adapter';
import { ToolRegistryAdapter } from './outbound/adapters/tool-registry.adapter';
import { CursorOverlayHttpAdapter } from './outbound/adapters/cursor-overlay-http.adapter';
import { CursorOverlayPort } from './domain/contracts/cursor-overlay.port';
import { AppPermissionPolicy, FilePermissionStore } from './outbound/tools/system/computer-use/permissions/app-permission.policy';
import { AppPermissionRouter } from './inbound/routers/app-permission.router';
import { TranscriptionToolsProvider } from './outbound/tools/system/ai/transcription.tools';
import { ShellToolsProvider } from './outbound/tools/system/bash/shell.tools';
import { BrowseCliToolsProvider } from './outbound/tools/system/browser/browse-cli.tools';
import { AstGrepToolsProvider } from './outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from './outbound/tools/system/code/code.tools';
import { CodeModeToolsProvider } from './outbound/tools/system/code-mode/code-mode.tools';
import { ComputerUseToolsProvider } from './outbound/tools/system/computer-use/computer-use.tools';
import { DapToolsProvider } from './outbound/tools/system/dap/dap.tools';
import { DirToolsProvider } from './outbound/tools/system/filesystem/dir.tools';
import { FileOpsToolsProvider } from './outbound/tools/system/filesystem/file-ops.tools';
import { FileReadToolsProvider } from './outbound/tools/system/filesystem/file-read.tools';
import { FileWriteToolsProvider } from './outbound/tools/system/filesystem/file-write.tools';
import { HttpToolsProvider } from './outbound/tools/system/general/http.tools';
import { GitToolsProvider } from './outbound/tools/system/git/git.tools';
import { GitBranchToolsProvider } from './outbound/tools/system/git/git-branch.tools';
import { GitCoreToolsProvider } from './outbound/tools/system/git/git-core.tools';
import { GitRemoteToolsProvider } from './outbound/tools/system/git/git-remote.tools';
import { GitStashToolsProvider } from './outbound/tools/system/git/git-stash.tools';
import { GitTagToolsProvider } from './outbound/tools/system/git/git-tag.tools';
import { LspToolsProvider } from './outbound/tools/system/lsp/lsp.tools';
import { OfficeToolsProvider } from './outbound/tools/system/office/office.tools';

@Module({
  imports: [
    TypeOrmModule.forFeature([ToolEntity, ToolGroupEntity, AgentEntity, ToolCallPermissionEntity]),
    GlobalModule,
    McpsModule,
    TerminalModule,
    LspModule,
    FilesystemModule,
    DapModule,
    BrowseSessionsModule,
  ],
  providers: [
    ToolRepository,
    ToolRouter,
    ToolGroupRouter,
    OfficeRouter,
    QueryToolsUseCase,
    QueryToolByIdUseCase,
    CreateToolUseCase,
    UpdateToolUseCase,
    DeleteToolUseCase,
    QueryToolGroupsUseCase,
    FindToolGroupBySlugUseCase,
    CreateToolGroupUseCase,
    ToolRegistryAdapter,
    GitValidationService,
    HttpValidationService,
    BashAdapter,
    {
      provide: BashExecutionPort,
      useExisting: BashAdapter,
    },
    HttpFetchAdapter,
    McpToolClientAdapter,
    {
      provide: HttpFetchContract,
      useExisting: HttpFetchAdapter,
    },
    {
      provide: McpToolClientContract,
      useExisting: McpToolClientAdapter,
    },
    {
      provide: ToolRegistryContract,
      useExisting: ToolRegistryAdapter,
    },
    CursorOverlayHttpAdapter,
    {
      provide: CursorOverlayPort,
      useExisting: CursorOverlayHttpAdapter,
    },
    {
      // Single shared per-app allow-list, used by both the tools and the UI router.
      provide: AppPermissionPolicy,
      useFactory: () => new AppPermissionPolicy(new FilePermissionStore()),
    },
    AppPermissionRouter,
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
    ShellToolsProvider,
    ComputerUseToolsProvider,
    CodeToolsProvider,
    AstGrepToolsProvider,
    LspToolsProvider,
    DapToolsProvider,
    TranscriptionService,
    TranscriptionToolsProvider,
    OfficeConversionService,
    OfficeToolsProvider,
    BrowseCliToolsProvider,
    CodeModeToolsProvider,
    WorkspaceToolDispatcher,
    ToolDiscoveryService,
    DiscoveryToolSetBuilder,
    BackgroundProcessRegistry,
    CapabilityCatalogService,
    CapabilityPermissionPolicyService,
  ],
  exports: [
    QueryToolsUseCase,
    QueryToolByIdUseCase,
    CreateToolUseCase,
    UpdateToolUseCase,
    DeleteToolUseCase,
    FindToolGroupBySlugUseCase,
    CreateToolGroupUseCase,
    ToolRegistryAdapter,
    ToolRegistryContract,
    ToolDiscoveryService,
    WorkspaceToolDispatcher,
    DiscoveryToolSetBuilder,
    BackgroundProcessRegistry,
    BashAdapter,
    BashExecutionPort,
    ToolRepository,
    CapabilityCatalogService,
    CapabilityPermissionPolicyService,
  ],
})
export class ToolsModule {}
