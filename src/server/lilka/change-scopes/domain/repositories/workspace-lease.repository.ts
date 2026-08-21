import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { WorkspaceLeaseEntity } from '../entities/workspace-lease.entity';

@Injectable()
export class WorkspaceLeaseRepository {
  constructor(@InjectRepository(WorkspaceLeaseEntity) private readonly repository: Repository<WorkspaceLeaseEntity>) {}

  findByExecution(scopeId: string, executionId: string, attemptId: string): Promise<WorkspaceLeaseEntity | null> {
    return this.repository.findOne({ where: { scopeId, executionId, attemptId } });
  }

  findActiveByScopeId(scopeId: string): Promise<WorkspaceLeaseEntity[]> {
    return this.repository.find({ where: { scopeId, releasedAt: IsNull() }, order: { startedAt: 'ASC' } });
  }

  create(input: Partial<WorkspaceLeaseEntity>): Promise<WorkspaceLeaseEntity> {
    return this.repository.save(this.repository.create(input));
  }

  async update(id: string, patch: Partial<WorkspaceLeaseEntity>): Promise<WorkspaceLeaseEntity | null> {
    await this.repository.update(id, patch);
    return this.repository.findOne({ where: { id } });
  }
}
