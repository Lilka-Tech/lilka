import { expect, it } from 'bun:test';
import { verifyOperationalMaintenanceSchema } from '@/server/lilka/memories/domain/services/operational-maintenance-schema';

it('rejects unverified schemas without issuing mutation commands', async () => {
  const calls: string[] = [];
  for (const rows of [[], Array(1001).fill({}), [{ type: 'trigger', name: 'extra', tbl_name: 'pages', sql: 'CREATE TRIGGER extra' }], [{ type: null }]]) {
    await expect(
      verifyOperationalMaintenanceSchema({
        isTransactionActive: true,
        query: async (sql: string) => {
          calls.push(sql);
          return rows;
        },
      } as any),
    ).rejects.toThrow();
  }
  expect(calls.every((sql) => sql.startsWith('SELECT') && sql.includes('LIMIT 1001'))).toBe(true);
  await expect(
    verifyOperationalMaintenanceSchema({
      isTransactionActive: false,
      query: async () => {
        throw new Error('must not query');
      },
    } as any),
  ).rejects.toThrow('transaction');
});
