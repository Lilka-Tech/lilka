import { describe, expect, it } from 'bun:test';
import { MEMORY_STRATEGY_CONFIGS } from '@/server/lilka/memory-strategies/outbound/seed/memory-strategies.config';
import { MemoryStrategySeed } from '@/server/lilka/memory-strategies/outbound/seed/memory-strategy.seed';

describe('MemoryStrategySeed', () => {
  it('creates the core and external MCP strategies idempotently', async () => {
    const created: string[] = [];
    const existing = new Set<string>();
    const repository: any = {
      findByKind: async (kind: string) => (existing.has(kind) ? { id: kind, kind } : null),
      save: async (data: any) => {
        created.push(data.kind);
        existing.add(data.kind);
        return { id: data.kind, ...data };
      },
    };
    const seed = new MemoryStrategySeed({ info: () => {} } as any, repository);

    await seed.seed();
    await seed.seed();

    expect(created).toEqual(MEMORY_STRATEGY_CONFIGS.map((config) => config.kind));
    expect(created.length).toBe(5);
  });
});
