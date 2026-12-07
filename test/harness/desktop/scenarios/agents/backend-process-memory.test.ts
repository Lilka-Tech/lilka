/** Private fixture: real current-runtime sample, no synthetic zeros or GC. */
import { expect, test } from 'bun:test';
import { backendProcessMemory } from '@/server/lilka/messages/domain/services/backend-process-memory';

test('process memory diagnostics expose finite metadata only and label physical-vs-logical correctly', () => {
  const sample = backendProcessMemory();
  expect(sample.pid).toBe(process.pid);
  expect(Number.isFinite(Date.parse(sample.observedAt))).toBe(true);
  expect(['bun', 'node']).toContain(sample.runtime);
  if (sample.status === 'available') {
    for (const field of ['rss', 'heapUsed', 'heapTotal', 'external'] as const) {
      expect(Number.isFinite(sample[field])).toBe(true);
      expect(sample[field]).toBeGreaterThanOrEqual(0);
    }
    if (sample.arrayBuffers !== undefined) expect(sample.arrayBuffers).toBeGreaterThanOrEqual(0);
    expect(sample.logicalPayloadAccounting).toBe(false);
    expect(Object.keys(sample).sort()).toEqual(
      [
        'status',
        'runtime',
        'pid',
        'observedAt',
        'rss',
        'heapUsed',
        'heapTotal',
        'external',
        'logicalPayloadAccounting',
        ...(sample.arrayBuffers === undefined ? [] : ['arrayBuffers']),
      ].sort(),
    );
  } else expect(['runtime-memory-api-unavailable', 'runtime-memory-sample-failed', 'runtime-memory-sample-invalid']).toContain(sample.reason);
});
