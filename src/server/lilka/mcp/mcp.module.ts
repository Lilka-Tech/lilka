import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolsModule } from '../tools/tools.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { McpServiceContract } from './domain/contracts/mcp-service.contract';
import { ToolRegistryContract } from './domain/contracts/tool-registry.contract';
import { McpEntity } from './domain/entities/mcp.entity';
import { McpRepository } from './domain/repositories/mcp.repository';
import { McpRegistry } from './domain/services/mcp.registry';
import { CreateMcpUseCase } from './domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from './domain/use-cases/delete-mcp.use-case';
import { QueryMcpByIdUseCase } from './domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from './domain/use-cases/query-mcps.use-case';
import { TryConnectMcpUseCase } from './domain/use-cases/try-connect-mcp.use-case';
import { UpdateMcpUseCase } from './domain/use-cases/update-mcp.use-case';
import { WarmupMcpConnectionsUseCase } from './domain/use-cases/warmup-mcp-connections.use-case';
import { McpFormatter } from './inbound/formatters/mcp.formatter';
import { McpRouter } from './inbound/routers/mcp.router';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { McpAdapter } from './outbound/adapters/mcp.adapter';
import { McpLifecycleAdapter } from './outbound/adapters/mcp-lifecycle.adapter';
import { ToolRegistryAdapter } from './outbound/adapters/tool-registry.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([McpEntity]), ToolsModule],
  providers: [
    McpRepository,
    McpRegistry,
    McpRouter,
    McpFormatter,
    McpLifecycleAdapter,
    McpAdapter,
    ToolRegistryAdapter,
    QueryMcpsUseCase,
    QueryMcpByIdUseCase,
    CreateMcpUseCase,
    UpdateMcpUseCase,
    DeleteMcpUseCase,
    TryConnectMcpUseCase,
    WarmupMcpConnectionsUseCase,
    {
      provide: McpServiceContract,
      useClass: McpAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: ToolRegistryContract,
      useClass: ToolRegistryAdapter,
    },
  ],
  exports: [McpServiceContract, McpRegistry, QueryMcpsUseCase, QueryMcpByIdUseCase, CreateMcpUseCase, UpdateMcpUseCase, DeleteMcpUseCase],
})
export class McpModule {}
