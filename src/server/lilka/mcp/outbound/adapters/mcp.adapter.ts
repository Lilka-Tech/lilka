import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { McpServiceContract } from '../../domain/contracts/mcp-service.contract';
import type { McpEntity } from '../../domain/entities/mcp.entity';
import type { McpConnectResult, McpCreateData, McpUpdateData } from '../../domain/types/mcp.types';
import { CreateMcpUseCase } from '../../domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '../../domain/use-cases/delete-mcp.use-case';
import { QueryMcpByIdUseCase } from '../../domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '../../domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '../../domain/use-cases/update-mcp.use-case';
import { WarmupMcpConnectionsUseCase } from '../../domain/use-cases/warmup-mcp-connections.use-case';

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
  }

  async warmupConnections(): Promise<Result<void>> {
    this.logger.info(`input=`);
    try {
      const result = await this.warmupMcpConnectionsUseCase.execute();
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async createMcp(data: McpCreateData): Promise<Result<{ mcp: McpEntity; connect: McpConnectResult }>> {
    this.logger.info(`name=${data.name}`);
    try {
      const result = await this.createMcpUseCase.execute(data);
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async updateMcp(data: McpUpdateData): Promise<Result<{ mcp: McpEntity | null; connect: McpConnectResult }>> {
    this.logger.info(`id=${data.id}`);
    try {
      const result = await this.updateMcpUseCase.execute(data);
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async deleteMcp(id: string): Promise<Result<void>> {
    this.logger.info(`id=${id}`);
    try {
      await this.deleteMcpUseCase.execute(id);
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async queryMcps(): Promise<Result<McpEntity[]>> {
    this.logger.info(`input=`);
    try {
      const result = await this.queryMcpsUseCase.execute();
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async queryMcpById(id: string): Promise<Result<McpEntity>> {
    this.logger.info(`id=${id}`);
    try {
      const mcp = await this.queryMcpByIdUseCase.execute(id);
      if (!mcp) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`MCP ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(mcp);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
