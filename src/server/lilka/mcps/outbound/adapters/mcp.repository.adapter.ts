import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, In, QueryDeepPartialEntity, Repository } from 'typeorm';
import { summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { McpEntity } from '../../domain/entities/mcp.entity';
import { type McpCatalogEntry, McpRepository } from '../../domain/repositories/mcp.repository';

@Injectable()
export class McpRepositoryAdapter implements McpRepository {
  constructor(
    @InjectRepository(McpEntity)
    private readonly repository: Repository<McpEntity>,
    @InjectPinoLogger(McpRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findCatalog(): Promise<McpCatalogEntry[]> {
    // Count the stored catalog in SQLite without hydrating tool schemas or credentials.
    return this.repository
      .createQueryBuilder('mcp')
      .select('mcp.id', 'id')
      .addSelect('mcp.name', 'name')
      .addSelect('mcp.transport', 'transport')
      .addSelect('mcp.command', 'command')
      .addSelect('mcp.url', 'url')
      .addSelect('mcp.originCapabilityId', 'originCapabilityId')
      .addSelect('mcp.originProjectId', 'originProjectId')
      .addSelect('mcp.isProjectShadow', 'isProjectShadow')
      .addSelect('COALESCE(json_array_length(mcp.tools), 0)', 'toolCount')
      .orderBy('mcp.createdAt', 'DESC')
      .getRawMany<McpCatalogEntry>()
      .then((rows) => rows.map((row) => ({ ...row, isProjectShadow: Boolean(row.isProjectShadow), toolCount: Number(row.toolCount) })));
  }

  async findAll(): Promise<McpEntity[]> {
    this.logger.info('Querying all MCPs');

    const mcps = await this.repository.find({ order: { createdAt: 'DESC' } });

    this.logger.info(`Found ${mcps.length} MCPs`);

    return mcps;
  }

  async findByIds(ids: UUID[]): Promise<McpEntity[]> {
    if (ids.length === 0) return [];
    return this.repository.find({ where: { id: In(ids) } });
  }

  async findByOriginProjectId(projectId: UUID): Promise<McpEntity[]> {
    return this.repository.find({ where: { originProjectId: projectId } });
  }

  async findProjectShadow(projectId: UUID, capabilityId: string): Promise<McpEntity | null> {
    return this.repository.findOne({
      where: {
        originProjectId: projectId,
        originCapabilityId: capabilityId,
        isProjectShadow: true,
      },
    });
  }

  async findById(id: UUID): Promise<McpEntity> {
    this.logger.info(`Querying MCP with id ${id}`);

    const mcp = await this.repository.findOne({ where: { id } });

    if (!mcp) {
      this.logger.info(`MCP with id ${id} not found`);
      throw new NotFoundException(`MCP with id ${id} not found`);
    }

    this.logger.info(`MCP with id ${id} found`);

    return mcp;
  }

  async create(data: DeepPartial<McpEntity>): Promise<McpEntity> {
    this.logger.info(`Creating MCP with data ${summarizeToolArgs(data as Record<string, unknown>)}`);

    const result = await this.repository.save(data);

    this.logger.info(`MCP ${result.id} created`);

    return this.findById(result.id);
  }

  async update(id: UUID, data: DeepPartial<McpEntity>): Promise<McpEntity> {
    this.logger.info(`Updating MCP with id ${id}`);

    await this.repository.update(id, data as QueryDeepPartialEntity<McpEntity>);

    this.logger.info(`MCP ${id} updated`);

    return this.findById(id);
  }

  async delete(id: UUID): Promise<McpEntity> {
    this.logger.info(`Deleting MCP with id ${id}`);

    const mcp = await this.findById(id);

    await this.repository.delete(id);

    this.logger.info(`MCP with id ${id} deleted`);

    return mcp;
  }
}
