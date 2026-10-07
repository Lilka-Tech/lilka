import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CurationSourceAccessService } from './curation-source-access.service';
import { frozenMemoryAgency } from './frozen-memory-agency';
import { resolveMemoryAcpSnapshot } from './memory-engine-acp-snapshot';

@Injectable()
export class MemoryEngineExecutionSnapshotService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sources: CurationSourceAccessService,
  ) {}
  async binding(taskId: string, stepId: string) {
    const task = await this.db.getRepository(TaskEntity).findOneBy({ id: taskId });
    if (!task?.triggerExecution?.curation?.engineRunId || task.triggerExecution.curation.reassessment) return null;
    const { authority } = await this.sources.authorize(taskId);
    const binding = authority.stageBindings?.find((binding) => binding.stepId === stepId);
    if (!binding?.agentId || binding.systemPrompt === undefined || (!binding.acpSnapshot && (!binding.modelId || !binding.modelSnapshot)))
      throw new Error('Frozen engine executor snapshot unavailable');
    return binding;
  }
  async stepContext(taskId: string, stepId: string) {
    const binding = await this.binding(taskId, stepId);
    if (!binding) return null;
    const { authority } = await this.sources.authorize(taskId);
    const graph = frozenMemoryAgency(authority)!;
    return {
      id: binding.stepId,
      name: binding.stepName!,
      description: binding.description ?? '',
      agentId: binding.agentId!,
      agencyId: binding.agencyId,
      allowedNextStepIds: binding.allowedNextStepIds!,
      finalStepId: binding.finalStepId!,
      failStepId: binding.failStepId!,
      agencyWorkflow: {
        name: 'Frozen memory engine',
        description: 'Execute the captured memory engine revision',
        members: graph.steps
          .filter((step) => step.agent)
          .map((step) => ({
            stepId: step.id,
            stepName: step.name,
            stepDescription: step.description,
            agentName: step.agent!.name,
            allowedNextStepIds: step.allowedNextStepIds,
          })),
      },
    };
  }
  async apply(taskId: string, stepId: string, agent: AgentEntity) {
    const binding = await this.binding(taskId, stepId);
    if (!binding) return agent;
    if (agent.id !== binding.agentId) throw new Error('Engine executor identity changed');
    if (binding.acpSnapshot) {
      const { authority } = await this.sources.authorize(taskId);
      if (agent.scopeProjectId && (authority.target.type !== 'project' || agent.scopeProjectId !== authority.target.id))
        throw new Error('Engine executor scope changed');
      const provider = await resolveMemoryAcpSnapshot(this.db.manager, agent, binding.acpSnapshot);
      return {
        ...agent,
        systemPrompt: binding.systemPrompt,
        model: null,
        modelId: null,
        acpProvider: provider,
        acpCommand: provider.command,
        acpArgs: JSON.stringify(provider.args ?? []),
        acpEnv: JSON.stringify(provider.envData ?? {}),
        acpOptions: binding.acpSnapshot.options,
        fallbackModelIds: [],
        fallbackModels: [],
        fallbackAcpProviderIds: [],
        fallbackAcpProviders: [],
        executionSequence: [{ type: 'acp' as const, id: provider.id }],
        resolvedExecutionSequence: [{ type: 'acp' as const, id: provider.id, entity: provider }],
      } as AgentEntity;
    }
    const current = await this.db.getRepository(ModelEntity).findOne({ where: { id: binding.modelId as never }, relations: { provider: true } });
    if (!current) throw new Error('Frozen engine model no longer available');
    const provider = await this.db.getRepository(ProviderEntity).findOneBy({ id: binding.modelSnapshot!.providerId });
    if (!provider) throw new Error('Frozen engine provider unavailable');
    // Credentials are resolved at execution, never stored in the run snapshot.
    const model = { ...current, ...binding.modelSnapshot, id: binding.modelId as ModelEntity['id'], provider } as ModelEntity;
    return {
      ...agent,
      systemPrompt: binding.systemPrompt,
      model,
      modelId: model.id,
      fallbackModelIds: [],
      fallbackModels: [],
      executionSequence: [{ type: 'model' as const, id: model.id }],
      resolvedExecutionSequence: [{ type: 'model' as const, id: model.id, entity: model }],
    } as AgentEntity;
  }
}
