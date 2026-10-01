import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { McpConnectionContract } from './domain/contracts/mcp-connection.contract';
import { McpEntity } from './domain/entities/mcp.entity';
import { McpRepository } from './domain/repositories/mcp.repository';
import { McpToolRepository } from './domain/repositories/mcp-tool.repository';
import { McpLifecycleCoordinator } from './domain/services/mcp-lifecycle-coordinator.service';
import { McpLiveEventService } from './domain/services/mcp-live-event.service';
import { McpSecurityPolicyService } from './domain/services/mcp-security-policy.service';
import { PluginMcpSecretResolverService } from './domain/services/plugin-mcp-secret-resolver.service';
import { ConnectMcpUseCase } from './domain/use-cases/connect-mcp.use-case';
import { CreateMcpUseCase } from './domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from './domain/use-cases/delete-mcp.use-case';
import { DisconnectMcpUseCase } from './domain/use-cases/disconnect-mcp.use-case';
import { ExecuteMcpToolUseCase } from './domain/use-cases/execute-mcp-tool.use-case';
import { QueryMcpByIdUseCase } from './domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpToolsUseCase } from './domain/use-cases/query-mcp-tools.use-case';
import { QueryMcpsUseCase } from './domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from './domain/use-cases/update-mcp.use-case';
import { McpRouter } from './inbound/routers/mcp.router';
import { McpRepositoryAdapter } from './outbound/adapters/mcp.repository.adapter';
import { McpConnectionAdapter } from './outbound/adapters/mcp-connection.adapter';
import { McpActionSurfaceExpansionMigrationSeed } from './outbound/seed/mcp-action-surface-expansion-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([McpEntity])],
  providers: [
    McpRouter,
    { provide: McpRepository, useClass: McpRepositoryAdapter },
    McpToolRepository,
    McpLifecycleCoordinator,
    McpLiveEventService,
    McpSecurityPolicyService,
    PluginMcpSecretResolverService,
    QueryMcpsUseCase,
    QueryMcpToolsUseCase,
    QueryMcpByIdUseCase,
    CreateMcpUseCase,
    UpdateMcpUseCase,
    DeleteMcpUseCase,
    ConnectMcpUseCase,
    DisconnectMcpUseCase,
    ExecuteMcpToolUseCase,
    McpConnectionAdapter,
    {
      provide: McpConnectionContract,
      useExisting: McpConnectionAdapter,
    },
    McpActionSurfaceExpansionMigrationSeed,
  ],
  exports: [
    McpRepository,
    QueryMcpsUseCase,
    QueryMcpToolsUseCase,
    QueryMcpByIdUseCase,
    CreateMcpUseCase,
    UpdateMcpUseCase,
    DeleteMcpUseCase,
    ConnectMcpUseCase,
    DisconnectMcpUseCase,
    ExecuteMcpToolUseCase,
    McpConnectionAdapter,
    McpConnectionContract,
    McpLiveEventService,
  ],
})
export class McpsModule {}
