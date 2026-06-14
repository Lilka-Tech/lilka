import { Injectable, NotFoundException } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { SyncPushNotifierContract } from '../contracts/sync-push-notifier.contract';
import { MemoryRepository } from '../repositories/memory.repository';

@Injectable()
export class UpdateMemoryUseCase {
  constructor(
    private readonly repository: MemoryRepository,
    private readonly syncPushNotifier: SyncPushNotifierContract,
  ) {}

  async execute(input: {
    id: UUID;
    title?: string;
    content?: string;
    tags?: string[] | null;
    metadata?: Record<string, unknown> | null;
    active?: boolean;
    source?: string | null;
  }) {
    const { id, ...data } = input;
    const memory = await this.repository.updateMemory(id, data);
    if (!memory) throw new NotFoundException(`Memory not found: ${id}`);
    await this.syncPushNotifier.notifyScopeChanged(memory.scopeType, memory.scopeId);
    return memory;
  }
}
