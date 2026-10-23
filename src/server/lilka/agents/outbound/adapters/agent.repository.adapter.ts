import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, type QueryDeepPartialEntity, type Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { assertCustomModelTarget, modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.service';
import { PluginAgentBindingEntity } from '@/server/lilka/plugins/domain/entities/plugin-agent-binding.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { runSerializedManagerTransaction, runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { routerModelEntries } from '@/server/shared/types/custom-model-router';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../../domain/entities/agent.entity';
import { AgentRepository } from '../../domain/repositories/agent.repository';

type ToolCallPermissionMutation = {
  kind: ToolCallPermissionKind;
  toolId?: UUID | null;
  mcpId?: UUID | null;
  skillId?: UUID | null;
  advisorAgentId?: UUID | null;
  advisorPolicy?: AdvisorPolicy | null;
};

@Injectable()
export class AgentRepositoryAdapter implements AgentRepository {
  private readonly agentRelations = [
    'model',
    'model.provider',
    'acpProvider',
    'toolCallPermissions',
    'toolCallPermissions.tool',
    'toolCallPermissions.tool.group',
    'toolCallPermissions.mcp',
    'toolCallPermissions.skill',
    'toolCallPermissions.skill.files',
    'toolCallPermissions.advisorAgent',
    'knowledgeLabBindings',
    'knowledgeLabBindings.lab',
  ] as const;

  constructor(
    @InjectRepository(AgentEntity)
    private readonly repository: Repository<AgentEntity>,
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepository: Repository<ToolCallPermissionEntity>,
    @InjectRepository(ModelEntity)
    private readonly modelRepository: Repository<ModelEntity>,
    @InjectRepository(AcpProviderEntity)
    private readonly acpProviderRepository: Repository<AcpProviderEntity>,
    @InjectPinoLogger(AgentRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAllAgents(): Promise<AgentEntity[]> {
    this.logger.info('Querying all agents');

    const agents = await this.repository.find({
      relations: [...this.agentRelations],
    });
    await this.hydrateFallbackModels(agents);
    await this.hydrateFallbackAcpProviders(agents);
    await this.hydrateExecutionSequence(agents);

    this.logger.info(`Found ${agents.length} agents`);

    return agents;
  }

  async findByProjectId(projectId: UUID): Promise<AgentEntity[]> {
    this.logger.info(`Querying agents for project ${projectId}`);

    const agents = await this.repository.find({
      where: { scopeProjectId: projectId },
      relations: [...this.agentRelations],
    });

    await this.hydrateFallbackModels(agents);
    await this.hydrateFallbackAcpProviders(agents);
    await this.hydrateExecutionSequence(agents);

    this.logger.info(`Found ${agents.length} agents for project ${projectId}`);

    return agents;
  }

  async findAgentById(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Querying agent with id ${id}`);

    const agent = await this.repository.findOne({
      where: { id },
      relations: [...this.agentRelations],
    });

    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      throw new NotFoundException(`Agent with id ${id} not found`);
    }

    await this.hydrateFallbackModels([agent]);
    await this.hydrateFallbackAcpProviders([agent]);
    await this.hydrateExecutionSequence([agent]);

    this.logger.info(`Agent with id ${id} found`);

    return agent;
  }

  async findAgentsByIds(ids: UUID[]): Promise<AgentEntity[]> {
    if (!ids || ids.length === 0) return [];

    this.logger.info(`Querying ${ids.length} agents by ids`);

    const agents = await this.repository.find({
      where: { id: In(ids) },
      relations: [...this.agentRelations],
    });

    await this.hydrateFallbackModels(agents);
    await this.hydrateFallbackAcpProviders(agents);
    await this.hydrateExecutionSequence(agents);

    this.logger.info(`Found ${agents.length} agents by ids`);

    return agents;
  }

  async createAgent(agent: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Creating agent with data ${JSON.stringify(agent)}`);

    const { toolCallPermissions, ...agentData } = agent as DeepPartial<AgentEntity>;
    const result = await runSerializedManagerTransaction(this.toolCallPermissionRepository.manager, async (manager) => {
      const savedAgent = await manager.getRepository(AgentEntity).save(agentData);
      if (toolCallPermissions?.length) {
        const permissionRepository = manager.getRepository(ToolCallPermissionEntity);
        const permissions = toolCallPermissions as ToolCallPermissionMutation[];
        await permissionRepository.save(this.buildPermissionRows(permissionRepository, savedAgent.id, permissions));
      }
      return savedAgent;
    });

    this.logger.info(`Agent ${result.id} created`);

    return await this.findAgentById(result.id);
  }

  async deleteAgent(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Deleting agent with id ${id}`);

    const agent = await this.findAgentById(id);

    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      throw new NotFoundException(`Agent with id ${id} not found`);
    }

    await runSerializedRepositoryWrite(this.repository, () => this.repository.delete(id));

    this.logger.info(`Agent with id ${id} deleted`);

    return agent;
  }

  async updateAgent(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const { id: _ignoredId, toolCallPermissions, ...agentData } = data as DeepPartial<AgentEntity> & { id?: UUID };
    const hasAgentUpdates = Object.keys(agentData).length > 0;

    if (toolCallPermissions) {
      await runSerializedManagerTransaction(this.toolCallPermissionRepository.manager, async (manager) => {
        if (hasAgentUpdates) {
          await manager.getRepository(AgentEntity).update(id, agentData as QueryDeepPartialEntity<AgentEntity>);
        }

        const permissionRepository = manager.getRepository(ToolCallPermissionEntity);
        if (toolCallPermissions) {
          // Plugin grants belong to their bindings, not to the capability editor's
          // replacement payload. Keep their identities stable in this transaction.
          const bindings = manager.connection.hasMetadata(PluginAgentBindingEntity)
            ? await manager.getRepository(PluginAgentBindingEntity).find({ where: { agentId: id, active: true } })
            : [];
          const managedIds = new Set(bindings.map((binding) => binding.permissionId).filter(Boolean));
          const existing = await permissionRepository.find({
            where: { agentId: id },
          });
          const managed = existing.filter((permission) => managedIds.has(permission.id));
          const removable = existing.filter((permission) => !managedIds.has(permission.id));
          if (removable.length) await permissionRepository.delete(removable.map((permission) => permission.id));
          const permissions = (toolCallPermissions as ToolCallPermissionMutation[]).filter(
            (permission) =>
              !managed.some(
                (grant) =>
                  grant.kind === permission.kind &&
                  (grant.skillId ?? null) === (permission.skillId ?? null) &&
                  (grant.mcpId ?? null) === (permission.mcpId ?? null) &&
                  (grant.toolId ?? null) === (permission.toolId ?? null),
              ),
          );
          if (permissions.length) await permissionRepository.save(this.buildPermissionRows(permissionRepository, id, permissions));
        }
      });
    } else if (hasAgentUpdates) {
      await runSerializedRepositoryWrite(this.repository, () => this.repository.update(id, agentData as QueryDeepPartialEntity<AgentEntity>));
    }

    this.logger.info(`Agent ${id} updated`);

    return await this.findAgentById(id);
  }

  private async hydrateFallbackModels(agents: AgentEntity[]): Promise<void> {
    const fallbackIds = [...new Set(agents.flatMap((agent) => agent.fallbackModelIds ?? []))];
    if (fallbackIds.length === 0) {
      for (const agent of agents) agent.fallbackModels = [];
      return;
    }

    const models = await this.modelRepository.find({
      where: { id: In(fallbackIds as UUID[]) },
      relations: ['provider'],
    });
    const modelById = new Map(models.map((model) => [model.id, model]));

    for (const agent of agents) {
      agent.fallbackModels = (agent.fallbackModelIds ?? []).map((id) => modelById.get(id)).filter((model): model is ModelEntity => Boolean(model));
    }
  }

  private async hydrateFallbackAcpProviders(agents: AgentEntity[]): Promise<void> {
    const fallbackIds = [...new Set(agents.flatMap((agent) => agent.fallbackAcpProviderIds ?? []))];
    if (fallbackIds.length === 0) {
      for (const agent of agents) agent.fallbackAcpProviders = [];
      return;
    }

    const providers = await this.acpProviderRepository.find({
      where: { id: In(fallbackIds as UUID[]) },
    });
    const providerById = new Map(providers.map((p) => [p.id, p]));

    for (const agent of agents) {
      agent.fallbackAcpProviders = (agent.fallbackAcpProviderIds ?? []).map((id) => providerById.get(id)).filter((p): p is AcpProviderEntity => Boolean(p));
    }
  }

  private async hydrateExecutionSequence(agents: AgentEntity[]): Promise<void> {
    const modelIds = new Set<string>();
    const acpIds = new Set<string>();

    for (const agent of agents) {
      for (const entry of agent.executionSequence ?? []) {
        if (entry.type === 'model') modelIds.add(entry.id);
        else if (entry.type === 'acp') acpIds.add(entry.id);
      }
    }

    const [models, acpProviders] = await Promise.all([
      modelIds.size > 0
        ? this.modelRepository.find({
            where: { id: In([...modelIds] as UUID[]) },
            relations: ['provider'],
          })
        : Promise.resolve([] as ModelEntity[]),
      acpIds.size > 0
        ? this.acpProviderRepository.find({
            where: { id: In([...acpIds] as UUID[]) },
          })
        : Promise.resolve([] as AcpProviderEntity[]),
    ]);

    // Custom models are deliberately a single level so no recursive resolution can change order.
    const customEntries = models.flatMap((model) => [...(model.executionSequence ?? []), ...routerModelEntries(model.routerConfig)]);
    const nestedModelIds = customEntries.filter((entry) => entry.type === 'model').map((entry) => entry.id);
    const nestedAcpIds = customEntries.filter((entry) => entry.type === 'acp').map((entry) => entry.id);
    const [nestedModels, nestedAcps] = await Promise.all([
      nestedModelIds.length
        ? this.modelRepository.find({
            where: { id: In(nestedModelIds) },
            relations: ['provider'],
          })
        : [],
      nestedAcpIds.length ? this.acpProviderRepository.find({ where: { id: In(nestedAcpIds) } }) : [],
    ]);
    const modelById = new Map([...models, ...nestedModels].map((m) => [m.id, m]));
    const acpById = new Map([...acpProviders, ...nestedAcps].map((p) => [p.id, p]));
    for (const model of models) {
      if (model.routerConfig)
        model.routerParticipants = [...new Set(routerModelEntries(model.routerConfig).map((entry) => entry.id))].flatMap((id) => {
          const participant = modelById.get(id);
          return participant ? [participant] : [];
        });
    }

    for (const agent of agents) {
      const resolved: ResolvedExecutionEntry[] = [];
      for (const selected of agent.executionSequence ?? []) {
        const custom = selected.type === 'model' ? modelById.get(selected.id) : undefined;
        const entries = custom?.routerConfig ? [selected] : (custom?.executionSequence ?? [selected]);
        if ((custom?.executionSequence || custom?.routerConfig) && selected.credentialId)
          throw new NotFoundException('Selecione a chave em cada etapa do modelo personalizado.');
        for (const entry of entries) {
          if (entry.type === 'model') {
            const entity = modelById.get(entry.id);
            if (entity) {
              if (custom?.executionSequence) assertCustomModelTarget(entity);
              resolved.push({
                type: 'model',
                id: entry.id,
                entity: modelWithCredential(entity, entry.credentialId),
              });
            } else if (custom?.executionSequence || entry.credentialId) {
              throw new NotFoundException('Uma etapa do modelo personalizado referencia um modelo removido.');
            } else {
              this.logger.warn(`Agent ${agent.id}: model ${entry.id} referenced in executionSequence no longer exists, skipping`);
            }
          } else {
            const entity = acpById.get(entry.id);
            if (entity) resolved.push({ type: 'acp', id: entry.id, entity });
            else if (custom?.executionSequence) throw new NotFoundException('Uma etapa do modelo personalizado referencia um ACP removido.');
            else this.logger.warn(`Agent ${agent.id}: ACP provider ${entry.id} referenced in executionSequence no longer exists, skipping`);
          }
        }
      }
      agent.resolvedExecutionSequence = resolved;
    }
  }

  private buildPermissionRows(
    permissionRepository: Repository<ToolCallPermissionEntity>,
    agentId: UUID,
    permissions: ToolCallPermissionMutation[],
  ): ToolCallPermissionEntity[] {
    return permissions.map((permission) =>
      permissionRepository.create({
        agentId,
        kind: permission.kind,
        toolId: permission.kind === ToolCallPermissionKind.TOOL ? permission.toolId : null,
        mcpId: permission.kind === ToolCallPermissionKind.MCP ? permission.mcpId : null,
        skillId: permission.kind === ToolCallPermissionKind.SKILL ? permission.skillId : null,
        advisorAgentId: permission.kind === ToolCallPermissionKind.ADVISOR ? permission.advisorAgentId : null,
        ...(permission.kind === ToolCallPermissionKind.ADVISOR ? { advisorPolicy: permission.advisorPolicy ?? null } : {}),
      }),
    );
  }
}
