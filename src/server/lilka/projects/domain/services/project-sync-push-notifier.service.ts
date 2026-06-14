import { Injectable } from '@nestjs/common';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class ProjectSyncPushNotifierService {
  constructor(private readonly projectRepository: ProjectRepository) {}

  async notifyScopeChanged(scopeType: MemoryScopeType, scopeId?: string | null): Promise<void> {
    if (scopeType !== MemoryScopeType.PROJECT || !scopeId) return;

    const project = await this.projectRepository.findById(scopeId);
    if (!project?.syncEnabled) return;

    await this.projectRepository.markPendingSyncPush(scopeId);
  }
}
