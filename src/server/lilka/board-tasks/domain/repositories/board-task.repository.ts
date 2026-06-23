import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';

import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';

import { BoardTaskEntity } from '../entities/board-task.entity';

@Injectable()
export class BoardTaskRepository {
  constructor(
    @InjectRepository(BoardTaskEntity)
    private readonly repository: Repository<BoardTaskEntity>,
    @InjectPinoLogger(BoardTaskRepository.name) readonly _logger: PinoLogger,
  ) {}

  async create(data: { projectId: string; title: string; description?: string | null; suggestedAgencyId?: string | null }): Promise<BoardTaskEntity> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async findByProjectId(projectId: string): Promise<BoardTaskEntity[]> {
    return this.repository.find({
      where: { projectId },
      order: { createdAt: 'DESC' },
    });
  }

  async findById(id: string): Promise<BoardTaskEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async updateStatus(id: string, status: BoardTaskStatus): Promise<void> {
    await this.repository.update(id, { status });
  }

  async update(id: string, data: Partial<Pick<BoardTaskEntity, 'executionTaskId' | 'status' | 'suggestedAgencyId'>>): Promise<void> {
    await this.repository.update(id, data);
  }

  async findByExecutionTaskId(executionTaskId: string): Promise<BoardTaskEntity | null> {
    return this.repository.findOne({ where: { executionTaskId } });
  }
}
