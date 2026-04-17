import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateMcpInput,
  MutationCreateMcpInput,
  MutationDeleteMcpInput,
  MutationUpdateMcpInput,
  QueryMcpByIdInput,
  type UpdateMcpInput,
} from '@/server/lilka/mcp/domain/dtos/mcp.dto';
import { McpResponseDto } from '@/server/lilka/mcp/inbound/response-dtos/mcp.response-dto';
import { CreateMcpUseCase } from '../../domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '../../domain/use-cases/delete-mcp.use-case';
import { QueryMcpByIdUseCase } from '../../domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '../../domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '../../domain/use-cases/update-mcp.use-case';
import { McpFormatter } from '../formatters/mcp.formatter';

@Router({ alias: 'mcpRouter' })
export class McpRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly updateMcpUseCase: UpdateMcpUseCase,
    private readonly deleteMcpUseCase: DeleteMcpUseCase,
    private readonly mcpFormatter: McpFormatter,
  ) {}

  @Query({
    output: McpResponseDto.QueryMcpsOutput,
  })
  async queryMcps() {
    this.logger.info(`input={}`);
    try {
      const mcps = await this.queryMcpsUseCase.execute();
      const result = this.mcpFormatter.toMcpListResponse(mcps);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryMcpByIdInput,
    output: McpResponseDto.QueryMcpByIdOutput,
  })
  async queryMcpById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const mcp = await this.queryMcpByIdUseCase.execute(data.id);
      const result = mcp ? this.mcpFormatter.toMcpResponse(mcp) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateMcpInput,
    output: McpResponseDto.MutationCreateMcpOutput,
  })
  async createMcp(@Input() input: CreateMcpInput) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.createMcpUseCase.execute(input);
      const response = this.mcpFormatter.toMcpCreateConnectResponse(result);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateMcpInput,
    output: McpResponseDto.MutationUpdateMcpOutput,
  })
  async updateMcp(@Input() input: UpdateMcpInput) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.updateMcpUseCase.execute(input);
      const response = this.mcpFormatter.toMcpUpdateConnectResponse(result);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteMcpInput,
    output: McpResponseDto.MutationDeleteMcpOutput,
  })
  async deleteMcp(@Input() input: { id: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.deleteMcpUseCase.execute(input.id);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
