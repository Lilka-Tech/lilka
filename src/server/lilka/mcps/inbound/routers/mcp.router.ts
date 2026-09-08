import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { McpConnectionContract } from '../../domain/contracts/mcp-connection.contract';
import type { McpEntity } from '../../domain/entities/mcp.entity';
import { ConnectMcpUseCase } from '../../domain/use-cases/connect-mcp.use-case';
import { CreateMcpUseCase } from '../../domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '../../domain/use-cases/delete-mcp.use-case';
import { DisconnectMcpUseCase } from '../../domain/use-cases/disconnect-mcp.use-case';
import { QueryMcpByIdUseCase } from '../../domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '../../domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '../../domain/use-cases/update-mcp.use-case';
import type { ConnectMcpInput, CreateMcpInput, DeleteMcpInput, DisconnectMcpInput, QueryMcpByIdInput, UpdateMcpInput } from '../dtos/mcp.dto';
import {
  ConnectMcpSchema,
  CreateMcpSchema,
  DeleteMcpSchema,
  DisconnectMcpSchema,
  McpListResponseSchema,
  McpResponseSchema,
  QueryMcpByIdSchema,
  UpdateMcpSchema,
} from '../dtos/mcp.dto';

@Router()
export class McpRouter {
  constructor(
    @InjectPinoLogger(McpRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly updateMcpUseCase: UpdateMcpUseCase,
    private readonly deleteMcpUseCase: DeleteMcpUseCase,
    private readonly connectMcpUseCase: ConnectMcpUseCase,
    private readonly disconnectMcpUseCase: DisconnectMcpUseCase,
    private readonly connection: McpConnectionContract,
  ) {}

  private withConnectionStatus(mcp: McpEntity) {
    return { ...mcp, connectionStatus: this.connection.isConnected(mcp.id) ? ('connected' as const) : ('disconnected' as const) };
  }

  @Query({
    output: McpListResponseSchema,
  })
  async queryMcps(): Promise<McpEntity[]> {
    this.logger.info('Querying MCPs');

    return (await this.queryMcpsUseCase.execute()).map((mcp) => this.withConnectionStatus(mcp));
  }

  @Query({
    input: QueryMcpByIdSchema,
    output: McpResponseSchema,
  })
  async queryMcpById(@Input() data: QueryMcpByIdInput): Promise<McpEntity> {
    this.logger.info(`Querying MCP with id ${data.id}`);

    return this.withConnectionStatus(await this.queryMcpByIdUseCase.execute(data.id));
  }

  @Mutation({
    input: CreateMcpSchema,
    output: McpResponseSchema,
  })
  async createMcp(@Input() data: CreateMcpInput): Promise<McpEntity> {
    this.logger.info(`Creating MCP with name ${data.name}`);

    return this.withConnectionStatus(await this.createMcpUseCase.execute(data).catch(throwDomainError));
  }

  @Mutation({
    input: UpdateMcpSchema,
    output: McpResponseSchema,
  })
  async updateMcp(@Input() data: UpdateMcpInput): Promise<McpEntity> {
    this.logger.info(`Updating MCP with id ${data.id}`);

    const { id, ...payload } = data;

    return this.withConnectionStatus(await this.updateMcpUseCase.execute(id, payload).catch(throwDomainError));
  }

  @Mutation({
    input: DeleteMcpSchema,
    output: McpResponseSchema,
  })
  async deleteMcp(@Input() data: DeleteMcpInput): Promise<McpEntity> {
    this.logger.info(`Deleting MCP with id ${data.id}`);

    return this.withConnectionStatus(await this.deleteMcpUseCase.execute(data.id));
  }

  @Mutation({
    input: ConnectMcpSchema,
    output: McpResponseSchema,
  })
  async connectMcp(@Input() data: ConnectMcpInput): Promise<McpEntity> {
    this.logger.info(`Connecting MCP with id ${data.id}`);

    return this.withConnectionStatus(await this.connectMcpUseCase.execute(data.id));
  }

  @Mutation({
    input: DisconnectMcpSchema,
    output: McpResponseSchema,
  })
  async disconnectMcp(@Input() data: DisconnectMcpInput): Promise<McpEntity> {
    this.logger.info(`Disconnecting MCP with id ${data.id}`);

    return this.withConnectionStatus(await this.disconnectMcpUseCase.execute(data.id));
  }
}
