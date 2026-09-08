import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { HistoryOverviewSchema } from '@/server/lilka/memories/inbound/dtos/history.dto';

it('preserves Chronicle processing provenance in the public response contract', () => {
  const chronicle = {
    id: randomUUID(),
    localDate: '2026-09-07',
    revision: 2,
    summary: 'Supported result',
    entries: null,
    sources: [],
    evidence: [],
    batchId: randomUUID(),
    taskId: randomUUID(),
    agencyVersion: 'curation-v2',
    promptVersion: 'sha256:fixture',
    createdAt: '2026-09-08T01:00:00.000Z',
  };
  const result = HistoryOverviewSchema.shape.chronicles.parse([
    {
      ...chronicle,
      privatePrompt: 'must not cross the response boundary',
    },
  ]);
  expect(result).toEqual([chronicle]);
  for (const field of ['batchId', 'agencyVersion', 'promptVersion']) {
    const incomplete: Record<string, unknown> = { ...chronicle };
    delete incomplete[field];
    expect(HistoryOverviewSchema.shape.chronicles.safeParse([incomplete]).success).toBe(false);
  }
});
