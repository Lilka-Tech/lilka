import { describe, expect, it } from 'bun:test';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { isScopeIntegrated } from '@/server/lilka/change-scopes/domain/services/change-scope-integration';

describe('change-scope-integration', () => {
  it('treats integrated status and integratedAt as integrated', () => {
    expect(isScopeIntegrated({ status: ChangeScopeStatus.INTEGRATED, integratedAt: null, integratedSnapshotId: null })).toBe(true);
    expect(isScopeIntegrated({ status: ChangeScopeStatus.QUIESCENT, integratedAt: new Date(), integratedSnapshotId: 'snap-1' })).toBe(true);
    expect(isScopeIntegrated({ status: ChangeScopeStatus.ACTIVE, integratedAt: null, integratedSnapshotId: null })).toBe(false);
  });
});
