import { describe, expect, it } from 'bun:test';
import {
  CloudProjectSharingLifecycleService,
  type ProjectSharingStateRepository,
  type ProjectSharingStateSnapshot,
} from '@/server/apps/coding-agents/cloud/domain/services/cloud-project-sharing-lifecycle.service';

// Spec anchors: CLOUD-10 (downgrade → read-only), CLOUD-11 (WHILE em retenção manter leitura, não
// apagar), CLOUD-12 (fim da retenção → arquivar). Reuses the state + grace pattern (env
// CLOUD_PROJECT_RETENTION_DAYS default 30) scoped per project.

function buildService() {
  const store = new Map<string, ProjectSharingStateSnapshot>();
  const repo: ProjectSharingStateRepository = {
    async find(projectId) {
      return store.get(projectId) ?? null;
    },
    async upsert(state) {
      store.set(state.projectId, state);
      return state;
    },
  };
  return { service: new CloudProjectSharingLifecycleService(repo), store };
}

const DAY = 24 * 60 * 60 * 1000;

describe('CloudProjectSharingLifecycleService', () => {
  it('enterReadOnly marks read_only and sets retentionEndsAt 30 days out by default (CLOUD-10)', async () => {
    const { service } = buildService();
    const at = new Date('2026-01-01T00:00:00.000Z');

    const state = await service.enterReadOnly('p1', 't1', 'downgrade', at);

    expect(state.status).toBe('read_only');
    expect(state.readOnlySince).toEqual(at);
    expect(state.retentionEndsAt).toEqual(new Date(at.getTime() + 30 * DAY));
  });

  it('does not archive while within the retention window; state stays read_only (CLOUD-11)', async () => {
    const { service, store } = buildService();
    const at = new Date('2026-01-01T00:00:00.000Z');
    await service.enterReadOnly('p1', 't1', 'downgrade', at);

    const archived = await service.archiveIfRetentionElapsed('p1', new Date(at.getTime() + 10 * DAY));

    expect(archived).toBe(false);
    expect(store.get('p1')?.status).toBe('read_only');
  });

  it('archives once the retention window has elapsed (CLOUD-12)', async () => {
    const { service, store } = buildService();
    const at = new Date('2026-01-01T00:00:00.000Z');
    await service.enterReadOnly('p1', 't1', 'expired', at);

    const archived = await service.archiveIfRetentionElapsed('p1', new Date(at.getTime() + 31 * DAY));

    expect(archived).toBe(true);
    expect(store.get('p1')?.status).toBe('archived');
  });
});
