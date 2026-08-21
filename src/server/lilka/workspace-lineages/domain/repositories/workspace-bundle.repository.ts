import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { WorkspaceBundleEntity } from '../entities/workspace-bundle.entity';
import { WorkspaceBundleStatus } from '../enums/workspace-lineage.enum';

@Injectable()
export class WorkspaceBundleRepository {
  constructor(@InjectRepository(WorkspaceBundleEntity) private readonly repository: Repository<WorkspaceBundleEntity>) {}

  create(input: Partial<WorkspaceBundleEntity>): Promise<WorkspaceBundleEntity> {
    return this.repository.save(this.repository.create(input));
  }

  findById(id: string): Promise<WorkspaceBundleEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByRootConversationId(rootConversationId: string): Promise<WorkspaceBundleEntity | null> {
    return this.repository.findOne({ where: { rootConversationId } });
  }

  findByRootTaskId(rootTaskId: string): Promise<WorkspaceBundleEntity | null> {
    return this.repository.findOne({ where: { rootTaskId } });
  }

  findReconcilable(): Promise<WorkspaceBundleEntity[]> {
    return this.repository.find({
      where: { status: In([WorkspaceBundleStatus.ACTIVE, WorkspaceBundleStatus.DEGRADED]) },
      order: { updatedAt: 'ASC' },
    });
  }

  async update(id: string, input: Partial<WorkspaceBundleEntity>): Promise<WorkspaceBundleEntity | null> {
    await this.repository.update(id, input);
    return this.findById(id);
  }
}
