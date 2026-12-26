import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderEntity } from '../entities/acp-provider.entity';

/**
 * Maintains a 1:1 managed `AgentEntity` (`AgentType.ACP_DIRECT`) for every
 * configured `AcpProviderEntity` so every ACP harness can be used directly as a
 * first-class Lilka agent (in chats, switches, and `@` orchestrations) while
 * still allowing custom agents to select any ACP provider as their engine.
 */
@Injectable()
export class AcpDirectAgentSyncService implements OnModuleInit {
  constructor(
    @InjectPinoLogger(AcpDirectAgentSyncService.name)
    private readonly logger: PinoLogger,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.dataSource?.isInitialized) return;
    try {
      await this.syncAll();
    } catch (error) {
      this.logger.warn(`ACP direct agent bootstrap sync skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async syncAll(): Promise<void> {
    if (!this.dataSource?.isInitialized) return;
    if (!this.dataSource.hasMetadata(AgentEntity) || !this.dataSource.hasMetadata(AcpProviderEntity)) return;
    const providers = await this.dataSource.getRepository(AcpProviderEntity).find();
    for (const provider of providers) {
      await this.syncForProvider(provider);
    }
  }

  async syncForProvider(provider: AcpProviderEntity): Promise<AgentEntity | null> {
    if (!this.dataSource?.isInitialized || !this.dataSource.hasMetadata(AgentEntity)) return null;
    return serializeDataSourceWrite(this.dataSource, async () => {
      const agentRepo = this.dataSource!.getRepository(AgentEntity);
      const existing = await agentRepo.findOne({ where: { managedAcpProviderId: provider.id } });
      const description = provider.registryId ? `Harness ACP (${provider.registryId})` : 'Harness ACP';
      const executionSequence = [{ type: 'acp' as const, id: provider.id, ...(provider.registryId ? { registryId: provider.registryId } : {}) }];

      if (existing) {
        existing.name = provider.name;
        existing.description = description;
        existing.type = AgentType.ACP_DIRECT;
        existing.scopeType = AgentScopeType.GLOBAL;
        existing.scopeProjectId = null;
        existing.acpProvider = { id: provider.id } as AcpProviderEntity;
        existing.executionSequence = executionSequence;
        existing.model = null;
        return agentRepo.save(existing);
      }

      const created = agentRepo.create({
        type: AgentType.ACP_DIRECT,
        name: provider.name,
        description,
        scopeType: AgentScopeType.GLOBAL,
        scopeProjectId: null,
        managedAcpProviderId: provider.id,
        acpProvider: { id: provider.id } as AcpProviderEntity,
        executionSequence,
        model: null,
      });
      return agentRepo.save(created);
    });
  }

  async removeForProvider(providerId: UUID): Promise<void> {
    if (!this.dataSource?.isInitialized || !this.dataSource.hasMetadata(AgentEntity)) return;
    await serializeDataSourceWrite(this.dataSource, async () => {
      await this.dataSource!.getRepository(AgentEntity).delete({ managedAcpProviderId: providerId });
    });
  }
}
