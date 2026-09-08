import { describe, expect, it } from 'bun:test';
import { QueryObserver } from '@tanstack/react-query';
import { createQueryClient } from '@/client/lilka/service/query-client';

describe('tool mutations refresh cached agent capabilities', () => {
  it('refreshes active catalogs and marks inactive agent caches stale for every tool mutation', async () => {
    const client = createQueryClient();
    const activeKey = [['toolRouter', 'queryCapabilityCatalog'], { input: { agentId: 'active' }, type: 'query' }];
    const inactiveKey = [['toolRouter', 'queryCapabilityCatalog'], { input: { agentId: 'inactive' }, type: 'query' }];
    let revision = 0;
    const observer = new QueryObserver(client, { queryKey: activeKey, queryFn: async () => revision });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await observer.refetch();
      for (const operation of [
        'saveTool',
        'savePack',
        'setSecret',
        'removeSecret',
        'bindMcp',
        'approve',
        'setEnabled',
        'applyRevocations',
        'remove',
        'removePack',
      ]) {
        client.setQueryData(inactiveKey, revision);
        const mutation = client.getMutationCache().build(client, {
          mutationKey: [['customToolRouter', operation]],
          mutationFn: async () => ++revision,
        });
        await mutation.execute(undefined);
        expect(client.getQueryData(activeKey)).toBe(revision);
        expect(client.getQueryState(inactiveKey)?.isInvalidated).toBe(true);
      }
      const before = revision;
      await client
        .getMutationCache()
        .build(client, { mutationKey: [['customToolRouter', 'test']], mutationFn: async () => ++revision })
        .execute(undefined);
      expect(client.getQueryData(activeKey)).toBe(before);
    } finally {
      unsubscribe();
      client.clear();
    }
  });

  it('refreshes after shared Harness mutations without invalidating unrelated catalogs', async () => {
    const client = createQueryClient();
    const key = [['toolRouter', 'queryCapabilityCatalog'], { input: { agentId: 'a' }, type: 'query' }];
    const unrelated = [['modelRouter', 'queryModels']];
    try {
      for (const operation of ['migrateV4', 'reconcile', 'decideTrust']) {
        client.setQueryData(key, []);
        client.setQueryData(unrelated, []);
        await client
          .getMutationCache()
          .build(client, { mutationKey: [['harnessRouter', operation]], mutationFn: async () => ({}) })
          .execute(undefined);
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
        expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
      }
    } finally {
      client.clear();
    }
  });
});
