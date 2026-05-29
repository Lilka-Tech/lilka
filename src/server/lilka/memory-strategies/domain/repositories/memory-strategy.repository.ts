import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type QueryDeepPartialEntity, Repository } from 'typeorm';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';
import { MemoryStrategyEntity } from '../entities/memory-strategy.entity';

@Injectable()
export class MemoryStrategyRepository {
  constructor(
    @InjectRepository(MemoryStrategyEntity)
    private readonly repository: Repository<MemoryStrategyEntity>,
  ) {}

  findAll(): Promise<MemoryStrategyEntity[]> {
    return this.repository.find({ order: { name: 'ASC' } });
  }

  findById(id: string): Promise<MemoryStrategyEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByKind(kind: MemoryStrategyKind): Promise<MemoryStrategyEntity | null> {
    return this.repository.findOne({ where: { kind } });
  }

  save(data: Partial<MemoryStrategyEntity>): Promise<MemoryStrategyEntity> {
    return this.repository.save(this.repository.create(data));
  }

  async update(id: string, data: Partial<MemoryStrategyEntity>): Promise<MemoryStrategyEntity | null> {
    await this.repository.update(id, data as QueryDeepPartialEntity<MemoryStrategyEntity>);
    return this.findById(id);
  }
}
