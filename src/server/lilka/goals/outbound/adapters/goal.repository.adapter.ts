import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type FindOptionsWhere, Repository } from 'typeorm';
import { GoalEntity, type GoalStatus } from '../../domain/entities/goal.entity';
import { GoalRepository } from '../../domain/repositories/goal.repository';
import type { CreateGoalPayload, UpdateGoalPayload } from '../../domain/types/goal.types';

@Injectable()
export class GoalRepositoryAdapter implements GoalRepository {
  constructor(
    @InjectPinoLogger(GoalRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(GoalEntity)
    private readonly repo: Repository<GoalEntity>,
  ) {}

  async findAll(filter?: { status?: GoalStatus }): Promise<GoalEntity[]> {
    this.logger.info(`input=${JSON.stringify(filter ?? {})}`);
    const where: FindOptionsWhere<GoalEntity> = {};
    if (filter?.status) where.status = filter.status;
    const result = await this.repo.find({ where, order: { updatedAt: 'DESC' } });
    this.logger.info(`completed count=${result.length}`);
    return result;
  }

  async findById(id: string): Promise<GoalEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }

  async findByConversationId(_conversationId: string): Promise<GoalEntity | null> {
    // TODO: implement once GoalEntity has a conversationId column
    return null;
  }

  async findRunnable(): Promise<GoalEntity[]> {
    const result = await this.repo.find({
      where: { status: 'active' },
      order: { updatedAt: 'ASC' },
    });
    if (result.length > 0) {
      this.logger.info(`findRunnable completed count=${result.length}`);
    }
    return result;
  }

  async create(input: CreateGoalPayload): Promise<GoalEntity> {
    this.logger.info(`input=${JSON.stringify({ title: input.title, executorType: input.executorType, maxIterations: input.maxIterations })}`);
    const entity = this.repo.create({
      title: input.title,
      objective: input.objective,
      successCriteria: input.successCriteria ?? null,
      stopConditions: input.stopConditions ?? null,
      maxIterations: input.maxIterations,
      iterationCount: input.iterationCount ?? 0,
      status: input.status ?? 'active',
      executorType: input.executorType,
      agentId: input.agentId ?? null,
      agencyId: input.agencyId ?? null,
      currentTaskId: input.currentTaskId ?? null,
      lastTaskId: input.lastTaskId ?? null,
      summary: input.summary ?? null,
      lastDecisionReason: input.lastDecisionReason ?? null,
      iterations: input.iterations ?? [],
      context: input.context ?? null,
    });
    const result = await this.repo.save(entity);
    this.logger.info(`completed id=${result.id}`);
    return result;
  }

  async update(input: UpdateGoalPayload): Promise<GoalEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: input.id })}`);
    const { id, ...fields } = input;
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) clean[key] = value;
    }
    if (Object.keys(clean).length > 0) {
      await this.repo.update(id, clean);
    }
    const result = await this.findById(id);
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }
}
