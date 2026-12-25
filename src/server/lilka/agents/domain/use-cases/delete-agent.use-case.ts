import { BadRequestException, ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, type Repository } from 'typeorm';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { ProjectSnapshotUnitOfWorkContract } from '@/server/lilka/projects/domain/contracts/project-snapshot-unit-of-work.contract';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

export type DeleteAgentOptions = { force?: boolean };

type AgentReference =
  | { type: 'step'; id: string; name: string; agencyId: string }
  | { type: 'trigger'; id: string; name: string | null; projectId: string | null };

function formatAgentReference(reference: AgentReference): string {
  const label = reference.name ? `"${reference.name}" ` : '';
  if (reference.type === 'step') return `station ${label}(id: ${reference.id}, lineId: ${reference.agencyId})`;
  return `trigger ${label}(id: ${reference.id})`;
}

function buildAgentInUseMessage(agentName: string | null | undefined, references: AgentReference[]): string {
  const summary = references.slice(0, 10).map(formatAgentReference).join('; ');
  const remaining = references.length > 10 ? `; and ${references.length - 10} more` : '';
  const target = agentName ? `Agent "${agentName}"` : 'Agent';
  return `${target} cannot be deleted because it is still referenced by: ${summary}${remaining}. Remove these references first or pass force=true to detach them.`;
}

@Injectable()
export class DeleteAgentUseCase {
  constructor(
    @InjectPinoLogger(DeleteAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    @InjectRepository(StepEntity) private readonly steps: Repository<StepEntity>,
    @InjectRepository(TriggerEntity) private readonly triggers: Repository<TriggerEntity>,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLinkContract?: ProjectLinkContract,
    @Optional() private readonly unitOfWork?: ProjectSnapshotUnitOfWorkContract,
    @Optional() @InjectRepository(HookDefinitionEntity) private readonly hooks?: Repository<HookDefinitionEntity>,
  ) {}

  async execute(id: UUID, options: DeleteAgentOptions = {}): Promise<AgentEntity> {
    if (this.unitOfWork) return this.unitOfWork.run(this, (transactional) => transactional.deleteWithinTransaction(id, options));
    return this.deleteWithinTransaction(id, options);
  }

  private async deleteWithinTransaction(id: UUID, options: DeleteAgentOptions): Promise<AgentEntity> {
    this.logger.info(`Deleting agent with id ${id}`);

    const agent = await this.agentRepository.findAgentById(id);
    if (isNativeAgentIdentity(agent)) {
      throw new BadRequestException(`Built-in or system agent cannot be deleted: ${agent.name}`);
    }

    const [stepReferences, triggerReferences] = await Promise.all([
      this.steps.find({ where: { agentId: id }, select: { id: true, agencyId: true, name: true } }),
      this.triggers.find({ where: { agentId: id }, select: { id: true, name: true, projectId: true } }),
    ]);

    const references: AgentReference[] = [
      ...stepReferences.map((step) => ({ type: 'step' as const, id: step.id, name: step.name, agencyId: step.agencyId })),
      ...triggerReferences.map((trigger) => ({ type: 'trigger' as const, id: trigger.id, name: trigger.name, projectId: trigger.projectId })),
    ];

    if (references.length > 0) {
      if (!options.force) {
        throw new ConflictException({
          message: buildAgentInUseMessage(agent.name, references),
          code: 'RESOURCE_IN_USE',
          resourceType: 'agent',
          resourceId: id,
          references,
        });
      }
      await this.detachReferences(
        stepReferences.map((step) => step.id),
        triggerReferences.map((trigger) => trigger.id),
      );
    }

    await this.projectLinkContract?.unlinkAgentFromAllProjects(id);
    await this.hooks?.delete({ ownerType: 'agent', ownerId: id });
    const deleted = await this.agentRepository.deleteAgent(id);

    this.logger.info(`Agent with id ${id} deleted`);

    return deleted;
  }

  private async detachReferences(stepIds: string[], triggerIds: string[]): Promise<void> {
    if (stepIds.length > 0 && typeof this.steps.update === 'function') {
      await this.steps.update({ id: In(stepIds as UUID[]) }, { agentId: null });
    }
    if (triggerIds.length > 0 && typeof this.triggers.update === 'function') {
      await this.triggers.update({ id: In(triggerIds) }, { agentId: null });
    }
  }
}
