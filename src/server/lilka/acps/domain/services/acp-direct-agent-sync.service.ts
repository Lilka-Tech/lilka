import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, In } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderEntity } from '../entities/acp-provider.entity';

function isUncustomizedDirectCopy(copy: AgentEntity, direct: AgentEntity): boolean {
  return (
    Boolean(copy.scopeProjectId) &&
    copy.type !== AgentType.ACP_DIRECT &&
    !copy.managedAcpProviderId &&
    !copy.systemPrompt?.trim() &&
    Boolean(direct.managedAcpProviderId && copy.acpProvider?.id === direct.managedAcpProviderId)
  );
}

async function hasAgentReferences(dataSource: DataSource, agentId: UUID): Promise<boolean> {
  const checks: Array<() => Promise<number>> = [];
  if (dataSource.hasMetadata(StepEntity)) checks.push(() => dataSource.getRepository(StepEntity).countBy({ agentId }));
  if (dataSource.hasMetadata(TriggerEntity)) checks.push(() => dataSource.getRepository(TriggerEntity).countBy({ agentId }));
  if (dataSource.hasMetadata(ConversationEntity)) checks.push(() => dataSource.getRepository(ConversationEntity).countBy({ targetId: agentId }));
  if (dataSource.hasMetadata(ToolCallPermissionEntity)) {
    const repo = dataSource.getRepository(ToolCallPermissionEntity);
    checks.push(() => repo.countBy({ agentId }));
    checks.push(() => repo.countBy({ advisorAgentId: agentId }));
  }
  if (dataSource.hasMetadata(HookDefinitionEntity)) {
    checks.push(() => dataSource.getRepository(HookDefinitionEntity).countBy({ ownerType: 'agent', ownerId: agentId }));
  }
  if (dataSource.hasMetadata(ConversationGenerationRunEntity)) {
    checks.push(() => dataSource.getRepository(ConversationGenerationRunEntity).countBy({ agentId }));
  }
  for (const run of checks) {
    if ((await run()) > 0) return true;
  }
  return false;
}

async function unlinkOrphanFromProject(dataSource: DataSource, projectId: string, agentId: string): Promise<void> {
  if (!dataSource.hasMetadata(ProjectEntity)) return;
  const projectRepo = dataSource.getRepository(ProjectEntity);
  const project = await projectRepo.findOne({ where: { id: projectId } });
  if (!project) return;
  const list = project.linkedAgentIds ?? [];
  const nextList = list.filter((id) => id !== agentId);
  const changedList = nextList.length !== list.length;
  const changedPrimary = project.linkedAgentId === agentId;
  if (!changedList && !changedPrimary) return;
  project.linkedAgentIds = nextList;
  if (changedPrimary) project.linkedAgentId = null;
  await projectRepo.save(project);
}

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
    await this.cleanupOrphanedDirectCopies();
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

  private async cleanupOrphanedDirectCopies(): Promise<void> {
    const dataSource = this.dataSource;
    if (!dataSource?.isInitialized || !dataSource.hasMetadata(ProjectSyncMappingEntity) || !dataSource.hasMetadata(AgentEntity)) return;
    await serializeDataSourceWrite(dataSource, async () => {
      const agentRepo = dataSource.getRepository(AgentEntity);
      const mappingRepo = dataSource.getRepository(ProjectSyncMappingEntity);
      const directAgents = await agentRepo.find({ where: { type: AgentType.ACP_DIRECT } });
      if (directAgents.length === 0) return;

      const directById = new Map(directAgents.map((agent) => [agent.id, agent]));
      const mappings = await mappingRepo.find({ where: { entityType: 'agent', remoteRef: In([...directById.keys()]) } });

      for (const mapping of mappings) {
        if (!mapping.remoteRef || mapping.harnessRef !== `copy-agent:${mapping.remoteRef}` || !mapping.localId) continue;
        const direct = directById.get(mapping.remoteRef as UUID);
        if (!direct) continue;
        await this.reconcileDirectCopyMapping(dataSource, mapping, direct);
      }
    });
  }

  private async reconcileDirectCopyMapping(dataSource: DataSource, mapping: ProjectSyncMappingEntity, direct: AgentEntity): Promise<void> {
    const agentRepo = dataSource.getRepository(AgentEntity);
    const mappingRepo = dataSource.getRepository(ProjectSyncMappingEntity);
    const copy = await agentRepo.findOne({ where: { id: mapping.localId as UUID }, relations: ['acpProvider'] });
    if (!copy) {
      await mappingRepo.delete({ id: mapping.id });
      return;
    }
    if (!isUncustomizedDirectCopy(copy, direct)) return;
    if (await hasAgentReferences(dataSource, copy.id)) return;

    if (copy.scopeProjectId) await unlinkOrphanFromProject(dataSource, copy.scopeProjectId, copy.id);
    await agentRepo.delete({ id: copy.id });
    await mappingRepo.delete({ id: mapping.id });
    this.logger.info(`Removed orphaned project copy "${copy.name}" (${copy.id}) of global ACP_DIRECT agent ${direct.id}`);
  }
}
