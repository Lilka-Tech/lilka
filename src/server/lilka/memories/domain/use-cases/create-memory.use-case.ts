import { Injectable } from '@nestjs/common';
import { ProjectSyncPushNotifierService } from '@/server/lilka/projects/domain/services/project-sync-push-notifier.service';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository } from '../repositories/memory.repository';

export type CreateMemoryInput = {
  scopeType: MemoryScopeType;
  scopeId?: string | null;
  title: string;
  content: string;
  tags?: string[] | null;
  metadata?: Record<string, unknown> | null;
  active?: boolean;
  source?: string | null;
};

@Injectable()
export class CreateMemoryUseCase {
  constructor(
    private readonly repository: MemoryRepository,
    private readonly projectSyncPushNotifier: ProjectSyncPushNotifierService,
  ) {}

  async execute(input: CreateMemoryInput) {
    const memory = await this.repository.createMemory({
      ...input,
      scopeId: (input.scopeId ?? null) as UUID | null,
      active: input.active ?? true,
    });
    await this.projectSyncPushNotifier.notifyScopeChanged(input.scopeType, input.scopeId);
    return memory;
  }
}
