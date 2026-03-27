import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import { CommandEntity } from '@/server/modules/commands/domain/entities/command.entity';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/modules/tasks/domain/entities/task.entity';
import { MakeExecutionInput } from '../../inbound/dtos/execution.dtos';
import { ExecutionEntity } from '../entities/execution.entity';

@Injectable()
export class ExecutionService {
  constructor(
    @InjectRepository(ExecutionEntity)
    private readonly repository: Repository<ExecutionEntity>,
  ) {}

  async queryExecutionHistories(take: number = 20, offset: number = 0): Promise<ExecutionEntity[]> {
    return this.repository.find({
      relations: ['agency', 'step', 'command'],
      order: { createdAt: 'DESC' },
      take,
      skip: offset,
    });
  }

  async queryExecutionById(id: string): Promise<ExecutionEntity | null> {
    return this.repository.findOne({ where: { id }, relations: ['agency', 'step', 'command'] });
  }

  async queryExecutionHistoriesByAgency(
    agencyId: string,
    take: number = 20,
    offset: number = 0,
  ): Promise<ExecutionEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId } },
      relations: ['step', 'command'],
      order: { createdAt: 'DESC' },
      take,
      skip: offset,
    });
  }

  async queryExecutionHistoriesByType(
    type: 'agency' | 'step' | 'command' | 'raw',
    take: number = 20,
    offset: number = 0,
  ): Promise<ExecutionEntity[]> {
    return this.repository.find({
      where: { type },
      relations: ['agency', 'step', 'command'],
      order: { createdAt: 'DESC' },
      take,
      skip: offset,
    });
  }

  async queryExecutionsByTask(
    taskId: string,
    take: number = 50,
    offset: number = 0,
  ): Promise<ExecutionEntity[]> {
    return this.repository.find({
      where: { task: { id: taskId } },
      relations: ['step'],
      order: { createdAt: 'ASC' },
      take,
      skip: offset,
    });
  }

  async createExecution(data: MakeExecutionInput): Promise<ExecutionEntity> {
    const execution = this.repository.create({
      type: data.type,
      input: data.input,
      output: data.output,
    });

    if (data.agencyId) execution.agency = { id: data.agencyId } as AgencyEntity;
    if (data.stepId) execution.step = { id: data.stepId } as StepEntity;
    if (data.commandId) execution.command = { id: data.commandId } as CommandEntity;
    if (data.taskId) execution.task = { id: data.taskId } as TaskEntity;

    return this.repository.save(execution);
  }
}
