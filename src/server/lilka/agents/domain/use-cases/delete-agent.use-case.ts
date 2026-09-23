import { BadRequestException, ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { ProjectSnapshotUnitOfWorkContract } from '@/server/lilka/projects/domain/contracts/project-snapshot-unit-of-work.contract';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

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

  async execute(id: UUID): Promise<AgentEntity> {
    if (this.unitOfWork) return this.unitOfWork.run(this, (transactional) => transactional.deleteWithinTransaction(id));
    return this.deleteWithinTransaction(id);
  }

  private async deleteWithinTransaction(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Deleting agent with id ${id}`);

    const agent = await this.agentRepository.findAgentById(id);
    if (isNativeAgentIdentity(agent)) {
      throw new BadRequestException(`Built-in or system agent cannot be deleted: ${agent.name}`);
    }

    const [references, triggerReferences] = await Promise.all([
      this.steps.find({ where: { agentId: id }, select: { id: true, agencyId: true, name: true } }),
      this.triggers.find({ where: { agentId: id }, select: { id: true, name: true, projectId: true } }),
    ]);
    if (references.length > 0 || triggerReferences.length > 0) {
      throw new ConflictException({
        code: 'RESOURCE_IN_USE',
        resourceType: 'agent',
        resourceId: id,
        references: [
          ...references.map((step) => ({ type: 'step', id: step.id, name: step.name, agencyId: step.agencyId })),
          ...triggerReferences.map((trigger) => ({ type: 'trigger', id: trigger.id, name: trigger.name, projectId: trigger.projectId })),
        ],
      });
    }

    await this.projectLinkContract?.unlinkAgentFromAllProjects(id);
    await this.hooks?.delete({ ownerType: 'agent', ownerId: id });
    const deleted = await this.agentRepository.deleteAgent(id);

    this.logger.info(`Agent with id ${id} deleted`);

    return deleted;
  }
}
