import { expect, it } from 'bun:test';
import { forgetOperationalHistoricalVersion } from '@/server/lilka/memories/domain/services/operational-version-forgetting';

it('refuses missing transaction, mismatched versions and unresolved dependencies before destructive SQL', async () => {
  const target = { pageId: 'a'.repeat(32), workspaceId: 'b'.repeat(32), projectId: 'c'.repeat(32), path: 'fact.md', expectedBody: 'old fact' };
  for (const failure of ['transaction', 'version', 'proposal', 'audit'] as const) {
    const calls: string[] = [];
    const db = {
      isTransactionActive: failure !== 'transaction',
      query: async (sql: string) => {
        calls.push(sql);
        if (sql === 'PRAGMA foreign_keys') return [{ foreign_keys: 1 }];
        if (sql.includes('FROM pages')) return failure === 'version' ? [] : [{ id: target.pageId }];
        if (sql.includes('FROM auto_improve_proposals')) return failure === 'proposal' ? [{ id: 'proposal' }] : [];
        if (sql.includes('FROM audit_log')) return failure === 'audit' ? [{ id: 1 }] : [];
        return [];
      },
    };
    await expect(forgetOperationalHistoricalVersion(db as any, target)).rejects.toThrow();
    expect(calls.some((sql) => sql.startsWith('DELETE') || sql.startsWith('INSERT'))).toBe(false);
  }
});
