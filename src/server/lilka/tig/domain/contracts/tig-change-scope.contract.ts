import type { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';

export abstract class TigChangeScopeContract {
  abstract findScope(scopeId: string): Promise<ChangeScopeEntity | null>;
  abstract bindPrimarySession(scopeId: string, input: { rootId: string; sessionId: string; rootCheckpointId: string; currentCheckpointId: string }): Promise<void>;
}
