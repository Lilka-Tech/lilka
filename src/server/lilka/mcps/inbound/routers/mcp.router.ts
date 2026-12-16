import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { buildMcpExplorationPreview } from '@/server/shared/exploration/mcp-facet-preview';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { McpConnectionContract } from '../../domain/contracts/mcp-connection.contract';
import type { McpEntity } from '../../domain/entities/mcp.entity';
import { McpLiveEventService } from '../../domain/services/mcp-live-event.service';
import { McpSecurityPolicyService } from '../../domain/services/mcp-security-policy.service';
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
  McpCatalogResponseSchema,
  McpExplorationPreviewResponseSchema,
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
    private readonly liveEvents: McpLiveEventService,
    private readonly securityPolicy: McpSecurityPolicyService,
  ) {}

  @Query({ output: z.object({ allowedStdioCommands: z.array(z.string()) }) })
  async securityPolicyInfo() {
    return { allowedStdioCommands: [...this.securityPolicy.getAllowedCommands()].filter((name) => /^[a-zA-Z0-9._-]+$/.test(name)).sort() };
  }

  private withConnectionStatus(mcp: McpEntity) {
    return { ...mcp, connectionStatus: this.connection.isConnected(mcp.id) ? ('connected' as const) : ('disconnected' as const) };
  }

  @Query({ output: McpCatalogResponseSchema })
  async queryMcpCatalog() {
    return this.catalogSnapshot();
  }

  @Subscription({ output: McpCatalogResponseSchema })
  async *subscribeMcpCatalog(@Options() options: ProcedureOptions) {
    const changes = this.liveEvents.subscribe(options.signal);
    yield await this.catalogSnapshot();
    for await (const _ of changes) yield await this.catalogSnapshot();
  }

  private async catalogSnapshot() {
    return (await this.queryMcpsUseCase.executeCatalog()).map((mcp) => ({
      ...mcp,
      connectionStatus: this.connection.isConnected(mcp.id) ? ('connected' as const) : ('disconnected' as const),
    }));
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

  @Query({
    input: QueryMcpByIdSchema,
    output: McpExplorationPreviewResponseSchema,
  })
  async queryMcpExplorationPreview(@Input() data: QueryMcpByIdInput) {
    const mcp = await this.queryMcpByIdUseCase.execute(data.id);
    return buildMcpExplorationPreview({
      mcpId: mcp.id,
      mcpName: mcp.name,
      tools: (mcp.tools ?? []).map((tool) => ({
        mcpId: mcp.id,
        mcpName: mcp.name,
        name: tool.name,
        sourceName: tool.sourceName,
        description: tool.description,
        parametersSchema: tool.parametersSchema as Record<string, unknown>,
      })),
      profile: mcp.explorationProfile ?? null,
    });
  }

  @Mutation({
    input: CreateMcpSchema,
    output: McpResponseSchema,
  })
  async createMcp(@Input() data: CreateMcpInput): Promise<McpEntity> {
    this.logger.info(`Creating MCP with name ${data.name}`);

    const created = this.withConnectionStatus(await this.createMcpUseCase.execute(data).catch(throwDomainError));
    this.liveEvents.publishChanged();
    return created;
  }

  @Mutation({
    input: UpdateMcpSchema,
    output: McpResponseSchema,
  })
  async updateMcp(@Input() data: UpdateMcpInput): Promise<McpEntity> {
    this.logger.info(`Updating MCP with id ${data.id}`);

    const { id, ...payload } = data;

    const updated = this.withConnectionStatus(await this.updateMcpUseCase.execute(id, payload).catch(throwDomainError));
    this.liveEvents.publishChanged();
    return updated;
  }

  @Mutation({
    input: DeleteMcpSchema,
    output: McpResponseSchema,
  })
  async deleteMcp(@Input() data: DeleteMcpInput): Promise<McpEntity> {
    this.logger.info(`Deleting MCP with id ${data.id}`);

    const deleted = this.withConnectionStatus(await this.deleteMcpUseCase.execute(data.id));
    this.liveEvents.publishChanged();
    return deleted;
  }

  @Mutation({
    input: ConnectMcpSchema,
    output: McpResponseSchema,
  })
  async connectMcp(@Input() data: ConnectMcpInput): Promise<McpEntity> {
    this.logger.info(`Connecting MCP with id ${data.id}`);

    const connected = this.withConnectionStatus(await this.connectMcpUseCase.execute(data.id));
    this.liveEvents.publishChanged();
    return connected;
  }

  @Mutation({
    input: DisconnectMcpSchema,
    output: McpResponseSchema,
  })
  async disconnectMcp(@Input() data: DisconnectMcpInput): Promise<McpEntity> {
    this.logger.info(`Disconnecting MCP with id ${data.id}`);

    const disconnected = this.withConnectionStatus(await this.disconnectMcpUseCase.execute(data.id));
    this.liveEvents.publishChanged();
    return disconnected;
  }

  @Subscription({
    output: McpListResponseSchema,
  })
  async *subscribeMcps(@Options() options: ProcedureOptions) {
    this.logger.info('Subscribing to MCP inventory changes');

    // Attach the change listener BEFORE taking the snapshot so any publishChanged()
    // fired while the snapshot query is in-flight is captured (and coalesced into the
    // next re-emit) instead of being lost in the snapshot-vs-subscribe gap.
    const changes = this.liveEvents.subscribe(options.signal);

    // Emit the full list once as a snapshot, then re-emit on every change signal.
    yield await this.snapshot();
    for await (const _ of changes) {
      yield await this.snapshot();
    }
  }

  private async snapshot(): Promise<McpEntity[]> {
    return (await this.queryMcpsUseCase.execute()).map((mcp) => this.withConnectionStatus(mcp));
  }
}
