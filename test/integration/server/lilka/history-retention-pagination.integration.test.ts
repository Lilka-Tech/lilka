import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';

it('expires oldest rows across bounded pages, including tied timestamps, without touching another owner', async () => {
  const queries: string[] = [];
  const noop = () => {};
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [HistorySourceEntity],
    synchronize: true,
    logging: ['query'],
    logger: {
      logQuery: (query) => {
        queries.push(query);
      },
      logQueryError: noop,
      logQuerySlow: noop,
      logSchemaBuild: noop,
      logMigration: noop,
      log: noop,
    },
  }).initialize();
  try {
    const principalId = randomUUID(),
      foreign = randomUUID(),
      deviceId = randomUUID(),
      now = new Date('2026-09-07T12:00:00Z');
    const repo = db.getRepository(HistorySourceEntity);
    const rows = Array.from({ length: 405 }, (_, index) =>
      repo.create({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        principalId,
        deviceId,
        sourceKey: String(index),
        kind: 'computer-history',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: now,
        localDate: '2026-09-07',
        textPath: `events/${index}`,
        byteSize: 32 * 1024 ** 2,
        screenshotBytes: 0,
        state: index % 2 ? 'unavailable' : 'available',
      }),
    );
    await repo.save(rows);
    const other = await repo.save({ ...rows[0]!, id: randomUUID(), principalId: foreign, sourceKey: 'foreign' });
    const removed: string[] = [];
    const service = new HistoryService(
      db,
      {} as any,
      {
        remove: async (owner: string, path: string) => {
          expect(owner).toBe(principalId);
          removed.push(path);
        },
      } as any,
    );
    const setting = { principalId, policy: HistoryPolicySchema.parse({ maxBytes: 64 * 1024 ** 2 }) };
    queries.length = 0;
    expect(await (service as any).expirePolicy(setting, now)).toBe(403);
    const pages = queries.filter((query) => query.startsWith('SELECT') && query.includes('LIMIT'));
    expect(pages.length).toBe(4);
    expect(pages.every((query) => query.endsWith('LIMIT 200'))).toBe(true);
    expect(removed).toEqual(rows.slice(0, 403).map((row) => row.textPath));
    expect((await repo.findOneByOrFail({ id: rows[403]!.id })).state).toBe('unavailable');
    expect((await repo.findOneByOrFail({ id: rows[404]!.id })).state).toBe('available');
    expect((await repo.findOneByOrFail({ id: other.id })).byteSize).toBe(32 * 1024 ** 2);
    expect(await (service as any).expirePolicy(setting, now)).toBe(0);
    expect(removed.length).toBe(403);
    let checks = 0;
    expect(
      await (service as any).expirePolicy(setting, now, {
        bytes: 0,
        authorize: async () => {
          checks++;
        },
      }),
    ).toBe(0);
    // Retained rows need no filesystem authorization roundtrip. Actual removals
    // remain individually authorized in the revocation recovery suite.
    expect(checks).toBe(1);
    expect(removed.length).toBe(403);
  } finally {
    await db.destroy();
  }
});
