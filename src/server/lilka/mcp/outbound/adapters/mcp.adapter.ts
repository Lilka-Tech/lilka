import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { McpServiceContract } from '../../domain/contracts/mcp-service.contract';
import type { McpEntity } from '../../domain/entities/mcp.entity';
import {
  type McpConnectResult,
  type McpCreateData,
  McpService,
  type McpUpdateData,
} from '../../domain/services/mcp.service';

@Injectable()
export class McpAdapter extends McpServiceContract {
  private readonly logger = new Logger(McpAdapter.name);

  constructor(private readonly mcpService: McpService) {
    super();
  }

  async warmupConnections(): Promise<Result<void>> {
    this.logger.log('Warming up MCP connections via adapter');
    return ResultHelper.wrap(this.mcpService.warmupConnections());
  }

  async createMcp(
    data: McpCreateData,
  ): Promise<Result<{ mcp: McpEntity; connect: McpConnectResult }>> {
    this.logger.log(`Creating MCP ${data.name} via adapter`);
    return ResultHelper.wrap(this.mcpService.createMcp(data));
  }

  async updateMcp(
    data: McpUpdateData,
  ): Promise<Result<{ mcp: McpEntity | null; connect: McpConnectResult }>> {
    this.logger.log(`Updating MCP ${data.id} via adapter`);
    return ResultHelper.wrap(this.mcpService.updateMcp(data));
  }

  async deleteMcp(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting MCP ${id} via adapter`);
    return ResultHelper.wrap(this.mcpService.deleteMcp(id));
  }

  async queryMcps(): Promise<Result<McpEntity[]>> {
    this.logger.log('Querying all MCPs via adapter');
    return ResultHelper.wrap(this.mcpService.queryMcps());
  }

  async queryMcpById(id: string): Promise<Result<McpEntity>> {
    this.logger.log(`Querying MCP ${id} via adapter`);
    const mcp = await this.mcpService.queryMcpById(id);
    if (!mcp) {
      return ResultHelper.fail(new Error(`MCP ${id} not found`));
    }
    return ResultHelper.ok(mcp);
  }
}
