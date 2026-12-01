import { describe, expect, it } from 'bun:test';
import { SqliteIntegrityService } from '@/server/shared/database/sqlite-integrity.service';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('SqliteIntegrityService', () => {
  it('accepts a healthy database and checkpoints WAL during shutdown', async () => {
    const queries: string[] = [];
    const service = new SqliteIntegrityService(
      {
        isInitialized: true,
        options: { type: 'sqlite' },
        query: async (sql: string) => {
          queries.push(sql);
          return sql.includes('quick_check') ? [{ quick_check: 'ok' }] : [];
        },
      } as any,
      createPinoLoggerMock() as any,
    );

    await service.onApplicationBootstrap();
    await service.beforeApplicationShutdown();

    expect(queries).toEqual(['PRAGMA quick_check', 'PRAGMA wal_checkpoint(TRUNCATE)']);
  });

  it('rejects corrupt state before the server becomes ready', async () => {
    const service = new SqliteIntegrityService(
      { isInitialized: true, options: { type: 'sqlite' }, query: async () => [{ quick_check: 'database disk image is malformed' }] } as any,
      createPinoLoggerMock() as any,
    );

    await expect(service.onApplicationBootstrap()).rejects.toThrow('SQLite quick_check failed');
  });
});
