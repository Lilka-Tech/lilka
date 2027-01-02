import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { UsageSourceWatermarkEntity } from '@/server/lilka/usage/domain/entities/usage-source-watermark.entity';
import { TypeOrmUsageStoreRepository } from '@/server/lilka/usage/outbound/repositories/typeorm-usage-store.repository';

describe('TypeormUsageStoreRepository.saveWatermarks', () => {
  let ds: DataSource | null = null;

  afterEach(async () => {
    if (ds?.isInitialized) await ds.destroy();
    ds = null;
  });

  it('persists >2,000 composite-key watermarks in chunks without exceeding SQLite expression tree depth 1000', async () => {
    ds = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [UsageSourceWatermarkEntity],
      synchronize: true,
    });
    await ds.initialize();

    const store = new TypeOrmUsageStoreRepository(ds);
    const total = 2_500;
    const nowMs = Date.now();
    const items = Array.from({ length: total }, (_, index) => ({
      source: 'kiro',
      scope: `session-${index}.json`,
      mtimeMs: nowMs + index,
      byteOffset: index * 10,
      cursorValue: null,
      updatedAtMs: nowMs,
    }));

    // Insert 2,500 watermarks + duplicate update in one call
    await store.saveWatermarks([...items, { ...items[0]!, mtimeMs: nowMs + 999_999 }]);

    const saved = await store.listWatermarksBySource('kiro');
    expect(saved).toHaveLength(total);
    expect(saved.find((row) => row.scope === 'session-0.json')?.mtimeMs).toBe(nowMs + 999_999);

    // Re-upserting all 2,500 existing watermarks also succeeds without expression tree error
    await store.saveWatermarks(items.map((item) => ({ ...item, updatedAtMs: nowMs + 1 })));
    const updated = await store.listWatermarksBySource('kiro');
    expect(updated).toHaveLength(total);
    expect(updated.every((row) => row.updatedAtMs === nowMs + 1)).toBe(true);
  });
});
