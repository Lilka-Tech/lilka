import type { ChangeScopeEntity } from '../entities/change-scope.entity';
import { ChangeScopeStatus } from '../enums/change-scope.enum';

type ScopeIntegrationFields = Pick<ChangeScopeEntity, 'status' | 'integratedAt' | 'integratedSnapshotId'>;

/** Integration is authoritative metadata — workspace diffs must not imply pending promotion. */
export function isScopeIntegrated(scope: ScopeIntegrationFields): boolean {
  return scope.status === ChangeScopeStatus.INTEGRATED || Boolean(scope.integratedAt);
}
