import { Injectable } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { McpServiceContract } from '../../domain/contracts/mcp-service.contract';
import type { McpEntity } from '../../domain/entities/mcp.entity';
import type { McpConnectResult, McpCreateData, McpUpdateData } from '../../domain/types/mcp.types';
import { CreateMcpUseCase } from '../../domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '../../domain/use-cases/delete-mcp.use-case';
import { QueryMcpByIdUseCase } from '../../domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '../../domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '../../domain/use-cases/update-mcp.use-case';
import { WarmupMcpConnectionsUseCase } from '../../domain/use-cases/warmup-mcp-connections.use-case';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class McpAdapter extends McpServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly warmupMcpConnectionsUseCase: WarmupMcpConnectionsUseCase,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly updateMcpUseCase: UpdateMcpUseCase,
    private readonly deleteMcpUseCase: DeleteMcpUseCase,
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
  ) {
    super();
    this.logger.setContext(McpAdapter.name);
  }

  async warmupConnections(): Promise<Result<void>> {
    this.logger.info('Warming up MCP connections via adapter');
    return ResultHelper.wrap(this.warmupMcpConnectionsUseCase.execute());
  }

  async createMcp(
    data: McpCreateData,
  ): Promise<Result<{ mcp: McpEntity; connect: McpConnectResult }>> {
    this.logger.info(`Creating MCP ${data.name} via adapter`);
    return ResultHelper.wrap(this.createMcpUseCase.execute(data));
  }

  async updateMcp(
    data: McpUpdateData,
  ): Promise<Result<{ mcp: McpEntity | null; connect: McpConnectResult }>> {
    this.logger.info(`Updating MCP ${data.id} via adapter`);
    return ResultHelper.wrap(this.updateMcpUseCase.execute(data));
  }

  async deleteMcp(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting MCP ${id} via adapter`);
    return ResultHelper.wrap(this.deleteMcpUseCase.execute(id));
  }

  async queryMcps(): Promise<Result<McpEntity[]>> {
    this.logger.info('Querying all MCPs via adapter');
    return ResultHelper.wrap(this.queryMcpsUseCase.execute());
  }

  async queryMcpById(id: string): Promise<Result<McpEntity>> {
    this.logger.info(`Querying MCP ${id} via adapter`);
    const mcp = await this.queryMcpByIdUseCase.execute(id);
    if (!mcp) {
      return ResultHelper.fail(new Error(`MCP ${id} not found`));
    }
    return ResultHelper.ok(mcp);
  }
}
