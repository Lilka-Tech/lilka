import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import { CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { CustomToolCatalogService } from '@/server/lilka/tools/application/services/custom-tool-catalog.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { ProjectPermissionsSeederRegistry } from '@/server/lilka/tools/application/services/project-permissions-seeder-registry.service';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { WorkBrowserExecuteRunnerService } from '@/server/lilka/tools/application/services/work-browser-execute-runner.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { LspModule } from '../lsp/lsp.module';
import { McpEntity } from '../mcps/domain/entities/mcp.entity';
import { McpsModule } from '../mcps/mcps.module';
import { ModelsModule } from '../models/models.module';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ProvidersModule } from '../providers/providers.module';
import { TerminalModule } from '../terminal/terminal.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { RemoteTranscriptionService } from './application/services/remote-transcription.service';
import { BashExecutionPort } from './domain/contracts/bash-execution.port';
import { HttpAuthBindingResolverContract } from './domain/contracts/http-auth-binding-resolver.contract';
import { HttpFetchContract } from './domain/contracts/http-fetch.contract';
import { McpToolClientContract } from './domain/contracts/mcp-tool-client.contract';
import { ToolRegistryContract } from './domain/contracts/tool-registry.contract';
import { WorkBrowserPort } from './domain/contracts/work-browser.port';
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
import { HttpValidationService } from './domain/services/http-validation.service';
import { OfficeConversionService } from './domain/services/office-conversion.service';
import { ToolDiscoveryService } from './domain/services/tool-discovery.service';
import { CreateToolUseCase } from './domain/use-cases/create-tool.use-case';
import { CreateToolGroupUseCase } from './domain/use-cases/create-tool-group.use-case';
import { DeleteToolUseCase } from './domain/use-cases/delete-tool.use-case';
import { DeleteToolGroupUseCase } from './domain/use-cases/delete-tool-group.use-case';
import { FindToolGroupBySlugUseCase } from './domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolByIdUseCase } from './domain/use-cases/query-tool-by-id.use-case';
import { QueryToolGroupsUseCase } from './domain/use-cases/query-tool-groups.use-case';
import { QueryToolsUseCase } from './domain/use-cases/query-tools.use-case';
import { UpdateToolUseCase } from './domain/use-cases/update-tool.use-case';
import { AudioPromptController } from './inbound/controllers/audio-prompt.controller';
import { CustomToolRouter } from './inbound/routers/custom-tool.router';
import { OfficeRouter } from './inbound/routers/office.router';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolGroupRouter } from './inbound/routers/tool-group.router';
import { BashAdapter } from './outbound/adapters/bash.adapter';
import { DiscoveryToolSetBuilder } from './outbound/adapters/discovery-tool-set.builder';
import { HttpAuthBindingResolverAdapter } from './outbound/adapters/http-auth-binding-resolver.adapter';
import { HttpFetchAdapter } from './outbound/adapters/http-fetch.adapter';
import { McpToolClientAdapter } from './outbound/adapters/mcp-tool-client.adapter';
import { ToolRegistryAdapter } from './outbound/adapters/tool-registry.adapter';
import { WorkBrowserHttpAdapter } from './outbound/adapters/work-browser-http.adapter';
import { AstGrepToolsProvider } from './outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from './outbound/tools/system/code/code.tools';
import { HttpToolsProvider } from './outbound/tools/system/general/http.tools';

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
    ModelsModule,
    SkillsModule,
    McpsModule,
    TerminalModule,
    LspModule,
    FilesystemModule,
    UserSettingsModule,
  ],
  providers: [
    ToolRepository,
    ToolRouter,
    DotAgentsSdkSyncService,
    DotAgentsToolFilesService,
    ProjectPermissionsSeederRegistry,
    DotAgentsScriptRunnerService,
    DotAgentsScriptToolsSeed,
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
    DeleteToolGroupUseCase,
    ToolRegistryAdapter,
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
    WorkBrowserHttpAdapter,
    {
      provide: WorkBrowserPort,
      useExisting: WorkBrowserHttpAdapter,
    },
    WorkBrowserExecuteRunnerService,
    AudioPromptController,
    HttpToolsProvider,
    CodeToolsProvider,
    AstGrepToolsProvider,
    TranscriptionService,
    RemoteTranscriptionService,
    OfficeConversionService,
    WorkspaceToolDispatcher,
    ToolDiscoveryService,
    DiscoveryToolSetBuilder,
    CodeModeRunnerService,
    BackgroundProcessRegistry,
    CapabilityCatalogService,
    CapabilityPermissionPolicyService,
    CustomToolCatalogService,
    CustomToolRuntimeService,
  ],
  exports: [
    DotAgentsSdkSyncService,
    DotAgentsToolFilesService,
    ProjectPermissionsSeederRegistry,
    DotAgentsScriptRunnerService,
    DotAgentsScriptToolsSeed,
    QueryToolsUseCase,
    QueryToolByIdUseCase,
    CreateToolUseCase,
    UpdateToolUseCase,
    DeleteToolUseCase,
    FindToolGroupBySlugUseCase,
    CreateToolGroupUseCase,
    QueryToolGroupsUseCase,
    DeleteToolGroupUseCase,
    ToolRegistryAdapter,
    ToolRegistryContract,
    ToolDiscoveryService,
    WorkspaceToolDispatcher,
    DiscoveryToolSetBuilder,
    CodeModeRunnerService,
    BackgroundProcessRegistry,
    BashAdapter,
    BashExecutionPort,
    ToolRepository,
    CapabilityCatalogService,
    CapabilityPermissionPolicyService,
    CustomToolCatalogService,
    CustomToolRuntimeService,
    TranscriptionService,
    OfficeConversionService,
    WorkBrowserPort,
    WorkBrowserExecuteRunnerService,
  ],
})
export class ToolsModule {}
