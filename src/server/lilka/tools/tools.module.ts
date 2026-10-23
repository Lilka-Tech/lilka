import { ProvidersModule } from '../providers/providers.module';
import { RemoteTranscriptionService } from './application/services/remote-transcription.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import { CustomToolCatalogService } from '@/server/lilka/tools/application/services/custom-tool-catalog.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { DapModule } from '../dap/dap.module';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { LspModule } from '../lsp/lsp.module';
import { McpEntity } from '../mcps/domain/entities/mcp.entity';
import { McpsModule } from '../mcps/mcps.module';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { TerminalModule } from '../terminal/terminal.module';
import { ToolCallPermissionEntity } from '../tool-call-permissions/domain/entities/tool-call-permission.entity';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { VideoEditingModule } from '../video-editing/video-editing.module';
import { BashExecutionPort } from './domain/contracts/bash-execution.port';
import { CursorOverlayPort } from './domain/contracts/cursor-overlay.port';
import { HttpFetchContract } from './domain/contracts/http-fetch.contract';
import { McpToolClientContract } from './domain/contracts/mcp-tool-client.contract';
import { ToolRegistryContract } from './domain/contracts/tool-registry.contract';
import {
  CustomToolApprovalEntity,
  CustomToolExecutionTraceEntity,
  CustomToolMcpBindingEntity,
  CustomToolPackEntity,
  CustomToolRevisionEntity,
  CustomToolSecretEntity,
} from './domain/entities/custom-tool-support.entities';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolGroupEntity } from './domain/entities/tool-group.entity';
import { ToolRepository } from './domain/repositories/tool.repository';
import { BackgroundProcessRegistry } from './domain/services/background-process-registry.service';
import { CapabilityPermissionPolicyService } from './domain/services/capability-permission-policy.service';
import { GitValidationService } from './domain/services/git-validation.service';
import { HttpValidationService } from './domain/services/http-validation.service';
import { OfficeConversionService } from './domain/services/office-conversion.service';
import { ToolDiscoveryService } from './domain/services/tool-discovery.service';
import { CreateToolUseCase } from './domain/use-cases/create-tool.use-case';
import { CreateToolGroupUseCase } from './domain/use-cases/create-tool-group.use-case';
import { DeleteToolUseCase } from './domain/use-cases/delete-tool.use-case';
import { FindToolGroupBySlugUseCase } from './domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolByIdUseCase } from './domain/use-cases/query-tool-by-id.use-case';
import { QueryToolGroupsUseCase } from './domain/use-cases/query-tool-groups.use-case';
import { QueryToolsUseCase } from './domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from './domain/use-cases/update-tool.use-case';
import { AudioPromptController } from './inbound/controllers/audio-prompt.controller';
import { AppPermissionRouter } from './inbound/routers/app-permission.router';
import { CustomToolRouter } from './inbound/routers/custom-tool.router';
import { OfficeRouter } from './inbound/routers/office.router';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolGroupRouter } from './inbound/routers/tool-group.router';
import { BashAdapter } from './outbound/adapters/bash.adapter';
import { CursorOverlayHttpAdapter } from './outbound/adapters/cursor-overlay-http.adapter';
import { WorkBrowserHttpAdapter } from './outbound/adapters/work-browser-http.adapter';
import { WorkBrowserPort } from './domain/contracts/work-browser.port';
import { DiscoveryToolSetBuilder } from './outbound/adapters/discovery-tool-set.builder';
import { HttpAuthBindingResolverAdapter } from './outbound/adapters/http-auth-binding-resolver.adapter';
import { HttpFetchAdapter } from './outbound/adapters/http-fetch.adapter';
import { HttpAuthBindingResolverContract } from './domain/contracts/http-auth-binding-resolver.contract';
import { McpToolClientAdapter } from './outbound/adapters/mcp-tool-client.adapter';
import { ToolRegistryAdapter } from './outbound/adapters/tool-registry.adapter';
import { CustomToolsMigrationSeed } from './outbound/bootstrap/custom-tools-migration.seed';
import { TranscriptionToolsProvider } from './outbound/tools/system/ai/transcription.tools';
import { ShellToolsProvider } from './outbound/tools/system/bash/shell.tools';
import { ShellCommandsToolsProvider } from './outbound/tools/system/bash/shell-commands.tools';
import { AstGrepToolsProvider } from './outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from './outbound/tools/system/code/code.tools';
import { CodeModeToolsProvider } from './outbound/tools/system/code-mode/code-mode.tools';
import { ComputerUseToolsProvider } from './outbound/tools/system/computer-use/computer-use.tools';
import { WorkBrowserToolsProvider } from './outbound/tools/system/work-browser/work-browser.tools';
import { AppPermissionPolicy, FilePermissionStore } from './outbound/tools/system/computer-use/permissions/app-permission.policy';
import { DapToolsProvider } from './outbound/tools/system/dap/dap.tools';
import { DirToolsProvider } from './outbound/tools/system/filesystem/dir.tools';
import { FileOpsToolsProvider } from './outbound/tools/system/filesystem/file-ops.tools';
import { FileReadToolsProvider } from './outbound/tools/system/filesystem/file-read.tools';
import { FileWriteToolsProvider } from './outbound/tools/system/filesystem/file-write.tools';
import { WebSearchService } from './application/services/web-search.service';
import { WebSearchConfigService } from './domain/services/web-search-config.service';
import { HtmlContentExtractorService } from './domain/services/html-content-extractor.service';
import { WebOutboundRateLimiterService } from './domain/services/web-outbound-rate-limiter.service';
import { WebFetchService } from './application/services/web-fetch.service';
import { DuckDuckGoHtmlWebSearchAdapter } from './outbound/adapters/duckduckgo-html-web-search.adapter';
import { SearxngWebSearchAdapter } from './outbound/adapters/searxng-web-search.adapter';
import { HttpToolsProvider } from './outbound/tools/system/general/http.tools';
import { WebFetchToolsProvider } from './outbound/tools/system/general/web-fetch.tools';
import { WebSearchToolsProvider } from './outbound/tools/system/general/web-search.tools';
import { GitToolsProvider } from './outbound/tools/system/git/git.tools';
import { GitBranchToolsProvider } from './outbound/tools/system/git/git-branch.tools';
import { GitCoreToolsProvider } from './outbound/tools/system/git/git-core.tools';
import { GitRemoteToolsProvider } from './outbound/tools/system/git/git-remote.tools';
import { GitStashToolsProvider } from './outbound/tools/system/git/git-stash.tools';
import { GitTagToolsProvider } from './outbound/tools/system/git/git-tag.tools';
import { LspToolsProvider } from './outbound/tools/system/lsp/lsp.tools';
import { OfficeToolsProvider } from './outbound/tools/system/office/office.tools';
import { VideoEditingToolsProvider } from './outbound/tools/system/video/video-editing.tools';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ToolEntity,
      ToolGroupEntity,
      AgentEntity,
      ToolCallPermissionEntity,
      CustomToolPackEntity,
      CustomToolRevisionEntity,
      CustomToolSecretEntity,
      CustomToolMcpBindingEntity,
      CustomToolApprovalEntity,
      CustomToolExecutionTraceEntity,
      ProjectEntity,
      McpEntity,
    ]),
    GlobalModule,
    ProvidersModule,
    McpsModule,
    TerminalModule,
    LspModule,
    FilesystemModule,
    DapModule,
    UserSettingsModule,
    VideoEditingModule,
  ],
  providers: [
    ToolRepository,
    ToolRouter,
    CustomToolRouter,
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
    HttpAuthBindingResolverAdapter,
    McpToolClientAdapter,
    {
      provide: HttpFetchContract,
      useExisting: HttpFetchAdapter,
    },
    {
      provide: HttpAuthBindingResolverContract,
      useExisting: HttpAuthBindingResolverAdapter,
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
    WorkBrowserHttpAdapter,
    {
      provide: WorkBrowserPort,
      useExisting: WorkBrowserHttpAdapter,
    },
    {
      // Single shared per-app allow-list, used by both the tools and the UI router.
      provide: AppPermissionPolicy,
      useFactory: () => new AppPermissionPolicy(new FilePermissionStore()),
    },
    AppPermissionRouter,
    AudioPromptController,
    HttpToolsProvider,
    WebSearchConfigService,
    WebOutboundRateLimiterService,
    HtmlContentExtractorService,
    WebFetchService,
    WebFetchToolsProvider,
    SearxngWebSearchAdapter,
    DuckDuckGoHtmlWebSearchAdapter,
    WebSearchService,
    WebSearchToolsProvider,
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
    ShellCommandsToolsProvider,
    ComputerUseToolsProvider,
    WorkBrowserToolsProvider,
    CodeToolsProvider,
    AstGrepToolsProvider,
    LspToolsProvider,
    DapToolsProvider,
    TranscriptionService,
    RemoteTranscriptionService,
    TranscriptionToolsProvider,
    VideoEditingToolsProvider,
    OfficeConversionService,
    OfficeToolsProvider,
    CodeModeToolsProvider,
    WorkspaceToolDispatcher,
    ToolDiscoveryService,
    DiscoveryToolSetBuilder,
    BackgroundProcessRegistry,
    CapabilityCatalogService,
    CapabilityPermissionPolicyService,
    CustomToolCatalogService,
    CustomToolRuntimeService,
    CustomToolsMigrationSeed,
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
    CustomToolCatalogService,
    CustomToolRuntimeService,
    TranscriptionService,
    TranscriptionToolsProvider,
    VideoEditingToolsProvider,
  ],
})
export class ToolsModule {}
