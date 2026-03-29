import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ExecutionEntity, type ExecutionType } from '../entities/execution.entity';

export interface ExecutionCreateData {
  type: ExecutionType;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
  taskId?: string;
  input?: string;
  output?: string;
}

@Injectable()
export class ExecutionService {
  private readonly logger = new Logger(ExecutionService.name);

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
    type: ExecutionType,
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

  async createExecution(data: ExecutionCreateData): Promise<ExecutionEntity> {
    this.logger.debug(
      `Creating execution: type=${data.type} agencyId=${data.agencyId} stepId=${data.stepId} taskId=${data.taskId} commandId=${data.commandId}`,
    );

    const execution = this.repository.create({
      type: data.type,
      input: data.input,
      output: data.output,
      ...(data.agencyId && { agency: { id: data.agencyId } }),
      ...(data.stepId && { step: { id: data.stepId } }),
      ...(data.commandId && { command: { id: data.commandId } }),
      ...(data.taskId && { task: { id: data.taskId } }),
    });

    return this.repository.save(execution);
  }
}
