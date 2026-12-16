import { strict as assert } from 'node:assert';

type Write = {
  id: string;
  backend: string;
  status: string;
  scopeType: string;
  scopeId: string | null;
  taskId: string;
  batchId: string | null;
  sourceIds: string | null;
};

/** Audit gate only. Provider read-back and semantic source grounding remain required. */
export function verifyPositiveWrites(before: ReadonlySet<string>, writes: Write[], owner: string, sourceId: string) {
  const fresh = writes.filter((write) => !before.has(write.id));
  assert.ok(fresh.length > 0, 'Expected new provider writes');
  for (const write of fresh) {
    assert.equal(write.status, 'completed', 'Partial or unknown writes are not positive evidence');
    assert.equal(write.scopeType, 'user');
    assert.equal(write.scopeId, owner, 'Write must retain authorized owner');
    assert.ok(write.taskId && write.batchId, 'Write must identify task and batch');
    assert.deepEqual(JSON.parse(write.sourceIds ?? 'null'), [sourceId], 'Write must cite exactly this isolated source');
  }
  assert.deepEqual(
    [...new Set(fresh.map((write) => write.backend))].sort(),
    ['investigative', 'operational'],
    'Positive dual-provider scenario requires both providers',
  );
  return fresh;
}
