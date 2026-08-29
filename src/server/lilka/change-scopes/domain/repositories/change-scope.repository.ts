import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import { ChangeScopeStatus } from '../enums/change-scope.enum';

const VISIBLE_STATUSES = [
  ChangeScopeStatus.PREPARING,
  ChangeScopeStatus.ACTIVE,
  ChangeScopeStatus.QUIESCENT,
  ChangeScopeStatus.REVIEW_PENDING,
  ChangeScopeStatus.INTEGRATION_PENDING,
  ChangeScopeStatus.INTEGRATING,
  ChangeScopeStatus.CONFLICTED,
  ChangeScopeStatus.FAILED,
];

const REUSABLE_STATUSES = [
  ChangeScopeStatus.PREPARING,
  ChangeScopeStatus.ACTIVE,
  ChangeScopeStatus.QUIESCENT,
  ChangeScopeStatus.REVIEW_PENDING,
  ChangeScopeStatus.INTEGRATION_PENDING,
  ChangeScopeStatus.INTEGRATING,
];

@Injectable()
export class ChangeScopeRepository {
  constructor(@InjectRepository(ChangeScopeEntity) private readonly repository: Repository<ChangeScopeEntity>) {}

  findById(id: string): Promise<ChangeScopeEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByTaskId(taskId: string): Promise<ChangeScopeEntity | null> {
    return this.repository.findOne({ where: { taskId } });
  }

  findByGenerationRunId(generationRunId: string): Promise<ChangeScopeEntity | null> {
    return this.repository.findOne({ where: { generationRunId } });
  }

  findActiveByConversationId(conversationId: string): Promise<ChangeScopeEntity | null> {
    return this.repository.findOne({
      where: { conversationId, status: In(REUSABLE_STATUSES) },
      order: { lastMeaningfulActivityAt: 'DESC' },
    });
  }

  findVisibleByProjectId(projectId: string): Promise<ChangeScopeEntity[]> {
    return this.repository.find({
      where: { projectId, status: In(VISIBLE_STATUSES), workspacePath: Not(IsNull()) },
      order: { lastMeaningfulActivityAt: 'DESC', updatedAt: 'DESC' },
      take: 50,
    });
  }

  findOwnerScopesByProject(projectId: string, owner: { conversationId?: string | null; taskId?: string | null }): Promise<ChangeScopeEntity[]> {
    if (owner.taskId?.trim()) {
      return this.repository.find({
        where: { projectId, taskId: owner.taskId.trim() },
        order: { lastMeaningfulActivityAt: 'DESC', updatedAt: 'DESC' },
      });
    }
    if (owner.conversationId?.trim()) {
      return this.repository.find({
        where: { projectId, conversationId: owner.conversationId.trim() },
        order: { lastMeaningfulActivityAt: 'DESC', updatedAt: 'DESC' },
      });
    }
    return Promise.resolve([]);
  }

  findSiblingOwnerScopes(
    projectId: string,
    excludeScopeId: string,
    owner: { conversationId?: string | null; taskId?: string | null },
  ): Promise<ChangeScopeEntity[]> {
    if (owner.conversationId?.trim()) {
      return this.repository.find({
        where: { projectId, conversationId: owner.conversationId.trim(), id: Not(excludeScopeId) },
      });
    }
    if (owner.taskId?.trim()) {
      return this.repository.find({
        where: { projectId, taskId: owner.taskId.trim(), id: Not(excludeScopeId) },
      });
    }
    return Promise.resolve([]);
  }


  create(input: Partial<ChangeScopeEntity>): Promise<ChangeScopeEntity> {
    return this.repository.save(this.repository.create(input));
  }

  async update(id: string, patch: Partial<ChangeScopeEntity>): Promise<ChangeScopeEntity | null> {
    await this.repository.update(id, patch);
    return this.findById(id);
  }

  async recordFilesystemChange(id: string, patch: Partial<ChangeScopeEntity>): Promise<ChangeScopeEntity | null> {
    await this.repository.manager.transaction(async (manager) => {
      await manager.increment(ChangeScopeEntity, { id }, 'changeVersion', 1);
      await manager.update(ChangeScopeEntity, { id }, patch);
    });
    return this.findById(id);
  }
}
