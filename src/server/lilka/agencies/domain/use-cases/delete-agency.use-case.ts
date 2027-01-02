import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, type Repository } from 'typeorm';
import { ProjectSnapshotUnitOfWorkContract } from '@/server/lilka/projects/domain/contracts/project-snapshot-unit-of-work.contract';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectAgencyLinkContract } from '../contracts/project-agency-link.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

const TERMINAL_TASK_STATUSES = new Set<string>([TaskStatus.COMPLETED, TaskStatus.FAILED, TaskStatus.CANCELLED]);

type AgencyReference =
  | { type: 'step'; id: string; name: string; agencyId: string }
  | { type: 'task'; id: string; projectId: string | null | undefined; status?: string }
  | { type: 'trigger' | 'trigger-source'; id: string; name: string | null; projectId: string | null };

function isTerminalTask(task: Pick<TaskEntity, 'status'>): boolean {
  return Boolean(task.status) && TERMINAL_TASK_STATUSES.has(task.status);
}

function formatAgencyReference(reference: AgencyReference): string {
  if (reference.type === 'step') return `station "${reference.name}" (id: ${reference.id}, lineId: ${reference.agencyId})`;
  if (reference.type === 'task') {
    const statusLabel = reference.status ? `, status: ${reference.status}` : '';
    return `task (id: ${reference.id}${statusLabel})`;
  }
  const label = reference.name ? `"${reference.name}" ` : '';
  return `${reference.type} ${label}(id: ${reference.id})`;
}

function buildAgencyInUseMessage(id: string, references: AgencyReference[]): string {
  const summary = references.slice(0, 10).map(formatAgencyReference).join('; ');
  const remaining = references.length > 10 ? `; and ${references.length - 10} more` : '';
  return `Line (${id}) cannot be deleted because it is still referenced by: ${summary}${remaining}.`;
}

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

    const [stepReferences, taskReferences, triggerReferences] = await Promise.all([
      this.steps.find({ where: { subAgencyId: id }, select: { id: true, agencyId: true, name: true } }),
      this.tasks.find({ where: { agencyId: id }, select: { id: true, projectId: true, status: true } }),
      this.triggers.find({
        where: [{ agencyId: id }, { sourceAgencyId: id }],
        select: { id: true, name: true, projectId: true, agencyId: true, sourceAgencyId: true, isActive: true },
      }),
    ]);

    const activeTasks = taskReferences.filter((task) => !isTerminalTask(task));
    const terminalTasks = taskReferences.filter((task) => isTerminalTask(task));
    const activeTriggers = triggerReferences.filter((trigger) => trigger.isActive !== false);
    const inactiveTriggers = triggerReferences.filter((trigger) => trigger.isActive === false);

    const blockingReferences = this.buildBlockingReferences(id, stepReferences, activeTasks, activeTriggers);
    if (blockingReferences.length > 0) {
      throw new ConflictException({
        message: buildAgencyInUseMessage(id, blockingReferences),
        code: 'RESOURCE_IN_USE',
        resourceType: 'agency',
        resourceId: id,
        references: blockingReferences,
      });
    }

    await this.detachTerminalTasks(terminalTasks);
    await this.detachInactiveTriggers(id, inactiveTriggers);
    await this.projectAgencyLinkContract?.unlinkAgencyFromAllProjects(id);
    const deleted = await this.agencyRepository.delete(id);

    this.logger.info(`Agency with id ${id} deleted`);

    return deleted;
  }

  private buildBlockingReferences(
    id: UUID,
    stepReferences: Array<Pick<StepEntity, 'id' | 'name' | 'agencyId'>>,
    activeTasks: Array<Pick<TaskEntity, 'id' | 'projectId' | 'status'>>,
    activeTriggers: Array<Pick<TriggerEntity, 'id' | 'name' | 'projectId' | 'sourceAgencyId'>>,
  ): AgencyReference[] {
    return [
      ...stepReferences.map((step) => ({ type: 'step' as const, id: step.id, name: step.name, agencyId: step.agencyId })),
      ...activeTasks.map((task) => ({
        type: 'task' as const,
        id: task.id,
        projectId: task.projectId,
        ...(task.status ? { status: task.status } : {}),
      })),
      ...activeTriggers.map((trigger) => ({
        type: (trigger.sourceAgencyId === id ? 'trigger-source' : 'trigger') as 'trigger-source' | 'trigger',
        id: trigger.id,
        name: trigger.name,
        projectId: trigger.projectId,
      })),
    ];
  }

  private async detachTerminalTasks(terminalTasks: Array<Pick<TaskEntity, 'id'>>): Promise<void> {
    if (terminalTasks.length === 0 || typeof this.tasks.update !== 'function') return;
    await this.tasks.update({ id: In(terminalTasks.map((task) => task.id)) }, { agencyId: null, stepId: null });
  }

  private async detachInactiveTriggers(id: UUID, inactiveTriggers: Array<Pick<TriggerEntity, 'id' | 'agencyId' | 'sourceAgencyId'>>): Promise<void> {
    if (inactiveTriggers.length === 0 || typeof this.triggers.update !== 'function') return;
    for (const trigger of inactiveTriggers) {
      const patch: Partial<TriggerEntity> = {};
      if (trigger.agencyId === id) patch.agencyId = null;
      if (trigger.sourceAgencyId === id) patch.sourceAgencyId = null;
      if (Object.keys(patch).length > 0) await this.triggers.update(trigger.id, patch);
    }
  }
}
