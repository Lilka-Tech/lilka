import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { ChangeScopeEventEntity } from '../entities/change-scope-event.entity';

@Injectable()
export class ChangeScopeEventRepository {
  constructor(@InjectRepository(ChangeScopeEventEntity) private readonly repository: Repository<ChangeScopeEventEntity>) {}

  findByIdempotencyKey(idempotencyKey: string): Promise<ChangeScopeEventEntity | null> {
    return this.repository.findOne({ where: { idempotencyKey } });
  }

  findAfter(projectId: string, sequence: number): Promise<ChangeScopeEventEntity[]> {
    return this.repository.find({ where: { projectId, sequence: MoreThan(sequence) }, order: { sequence: 'ASC' }, take: 500 });
  }

  async nextSequence(projectId: string): Promise<number> {
    const result = await this.repository
      .createQueryBuilder('event')
      .select('COALESCE(MAX(event.sequence), 0)', 'sequence')
      .where('event.projectId = :projectId', { projectId })
      .getRawOne<{ sequence: number | string }>();
    return Number(result?.sequence ?? 0) + 1;
  }

  async lastSequence(projectId: string): Promise<number> {
    const result = await this.repository
      .createQueryBuilder('event')
      .select('COALESCE(MAX(event.sequence), 0)', 'sequence')
      .where('event.projectId = :projectId', { projectId })
      .getRawOne<{ sequence: number | string }>();
    return Number(result?.sequence ?? 0);
  }

  create(input: Partial<ChangeScopeEventEntity>): Promise<ChangeScopeEventEntity> {
    return this.repository.save(this.repository.create(input));
  }
}
