import { Injectable } from '@nestjs/common';
import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { SyncPushNotifierContract } from '../../domain/contracts/sync-push-notifier.contract';

@Injectable()
export class SyncPushNotifierNoopAdapter extends SyncPushNotifierContract {
  async notifyScopeChanged(_scopeType: MemoryScopeType, _scopeId?: string | null): Promise<void> {}
}
