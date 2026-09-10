import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectSnapshotUnitOfWorkContract } from '@/server/lilka/projects/domain/contracts/project-snapshot-unit-of-work.contract';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectAgencyLinkContract } from '../contracts/project-agency-link.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    @InjectPinoLogger(DeleteAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    @InjectRepository(StepEntity) private readonly steps: Repository<StepEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(TriggerEntity) private readonly triggers: Repository<TriggerEntity>,
    @Optional()
    @Inject(ProjectAgencyLinkContract)
    private readonly projectAgencyLinkContract?: ProjectAgencyLinkContract,
    @Optional() private readonly unitOfWork?: ProjectSnapshotUnitOfWorkContract,
  ) {}

  async execute(id: UUID): Promise<AgencyEntity> {
    if (this.unitOfWork) return this.unitOfWork.run(this, (transactional) => transactional.deleteWithinTransaction(id));
    return this.deleteWithinTransaction(id);
  }

  private async deleteWithinTransaction(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Deleting agency with id ${id}`);

    const target = await this.agencyRepository.findById(id).catch(() => null);
    if (target?.behaviorKey) {
      throw new ConflictException({ code: 'BEHAVIOR_MANAGED', resourceType: 'agency', resourceId: id, message: 'This agency is managed in the Behaviors hub' });
    }

    const [stepReferences, taskReferences, triggerReferences] = await Promise.all([
      this.steps.find({ where: { subAgencyId: id }, select: { id: true, agencyId: true, name: true } }),
      this.tasks.find({ where: { agencyId: id }, select: { id: true, projectId: true } }),
      this.triggers.find({
        where: [{ agencyId: id }, { sourceAgencyId: id }],
        select: { id: true, name: true, projectId: true, agencyId: true, sourceAgencyId: true },
      }),
    ]);
    if (stepReferences.length > 0 || taskReferences.length > 0 || triggerReferences.length > 0) {
      throw new ConflictException({
        code: 'RESOURCE_IN_USE',
        resourceType: 'agency',
        resourceId: id,
        references: [
          ...stepReferences.map((step) => ({ type: 'step', id: step.id, name: step.name, agencyId: step.agencyId })),
          ...taskReferences.map((task) => ({ type: 'task', id: task.id, projectId: task.projectId })),
          ...triggerReferences.map((trigger) => ({
            type: trigger.sourceAgencyId === id ? 'trigger-source' : 'trigger',
            id: trigger.id,
            name: trigger.name,
            projectId: trigger.projectId,
          })),
        ],
      });
    }

    await this.projectAgencyLinkContract?.unlinkAgencyFromAllProjects(id);
    const deleted = await this.agencyRepository.delete(id);

    this.logger.info(`Agency with id ${id} deleted`);

    return deleted;
  }
}
