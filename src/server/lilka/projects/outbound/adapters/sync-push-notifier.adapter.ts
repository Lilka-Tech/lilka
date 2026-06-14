import { Injectable } from '@nestjs/common';
import { SyncPushNotifierContract } from '@/server/lilka/memories/domain/contracts/sync-push-notifier.contract';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ProjectRepository } from '../../domain/repositories/project.repository';

@Injectable()
export class SyncPushNotifierAdapter extends SyncPushNotifierContract {
  constructor(private readonly projectRepository: ProjectRepository) {
    super();
  }

  async notifyScopeChanged(scopeType: MemoryScopeType, scopeId?: string | null): Promise<void> {
    if (scopeType !== MemoryScopeType.PROJECT || !scopeId) return;

    const project = await this.projectRepository.findById(scopeId);
    if (!project?.syncEnabled) return;

    await this.projectRepository.markPendingSyncPush(scopeId);
  }
}
