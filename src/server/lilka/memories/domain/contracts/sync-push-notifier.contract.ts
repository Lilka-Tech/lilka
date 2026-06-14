import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export abstract class SyncPushNotifierContract {
  abstract notifyScopeChanged(scopeType: MemoryScopeType, scopeId?: string | null): Promise<void>;
}
