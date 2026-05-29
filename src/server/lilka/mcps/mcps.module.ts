import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { McpConnectionContract } from './domain/contracts/mcp-connection.contract';
import { McpEntity } from './domain/entities/mcp.entity';
import { McpRepository } from './domain/repositories/mcp.repository';
import { McpToolRepository } from './domain/repositories/mcp-tool.repository';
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
import { McpConnectionAdapter } from './outbound/adapters/mcp-connection.adapter';
import { McpToolMapper } from './outbound/mappers/mcp-tool.mapper';

@Module({
  imports: [TypeOrmModule.forFeature([McpEntity])],
  providers: [
    McpRouter,
    McpRepository,
    McpToolRepository,
    McpToolMapper,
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
      useClass: McpConnectionAdapter,
    },
  ],
  exports: [
    QueryMcpsUseCase,
    QueryMcpToolsUseCase,
    QueryMcpByIdUseCase,
    CreateMcpUseCase,
    UpdateMcpUseCase,
    DeleteMcpUseCase,
    ConnectMcpUseCase,
    DisconnectMcpUseCase,
    ExecuteMcpToolUseCase,
  ],
})
export class McpsModule {}
