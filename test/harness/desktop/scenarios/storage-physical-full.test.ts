import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { assertPhysicalFullCanonical, assertPhysicalFullProof, PHYSICAL_PREFIX, physicalFullSnapshotEvidence } from './storage-physical-full.mjs';

test('physical proof requires scoped native SQLITE_FULL; ENOSPC alone or invented errno does not pass', () => {
  const proof = { code: 'SQLITE_FULL', conversationId: 'owned', lineDigest: 'a'.repeat(64), observedAt: new Date().toISOString(), errno: 13 };
  expect(assertPhysicalFullProof(proof, 'owned')).toEqual(proof);
  for (const mutation of [
    { code: 'ENOSPC' },
    { code: 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED' },
    { conversationId: 'foreign' },
    { errno: 1 },
    { lineDigest: 'missing' },
  ])
    expect(() => assertPhysicalFullProof({ ...proof, ...mutation }, 'owned')).toThrow('NOT_PROVEN');
});
test('physical failure canonical must equal confirmed journal exactly with immutable IDs/digests', () => {
  const body = JSON.stringify([{ partIndex: 0, type: 'text-delta', payload: { text: PHYSICAL_PREFIX } }]),
    snapshot = {
      runs: [{ id: 'run', status: 'error' }],
      messages: [{ id: 'message', role: 'assistant', lifecycleStatus: 'failed', content: JSON.stringify(PHYSICAL_PREFIX) }],
      batches: [{ id: 'batch', modelCallId: 'call', partIndexStart: 0, partIndexEnd: 0, body, digest: createHash('sha256').update(body).digest('hex') }],
    };
  expect(assertPhysicalFullCanonical(snapshot, snapshot).confirmedBytes).toBe(Buffer.byteLength(PHYSICAL_PREFIX));
  for (const mutate of [
    (value: any) => (value.messages[0].content = '"provisional"'),
    (value: any) => (value.batches[0].id = 'newbatch'),
    (value: any) => (value.runs[0].status = 'running'),
  ]) {
    const changed = structuredClone(snapshot);
    mutate(changed);
    expect(() => assertPhysicalFullCanonical(snapshot, changed)).toThrow();
  }
});

test('owned external WAL truncate is a genuine global physical checkpoint and preserves SQLite content', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const { Database } = await import('bun:sqlite'),
    path = await import('node:path'),
    { physicalDatabaseState, truncateOwnedWal } = await import('./storage-physical-full.mjs');
  const filename = path.join(process.env.LILKA_DATA_DIR, `wal-${crypto.randomUUID()}.sqlite`),
    db = new Database(filename);
  try {
    db.exec('PRAGMA journal_mode=WAL');
    db.exec('PRAGMA wal_autocheckpoint=0');
    db.exec('CREATE TABLE canonical(value TEXT)');
    db.query('INSERT INTO canonical VALUES(?)').run('unchanged prefix ' + 'π'.repeat(10000));
    const before = await physicalDatabaseState(filename);
    expect(before.journalMode).toBe('wal');
    expect(before.sizes['-wal']).toBeGreaterThan(0);
    expect((await truncateOwnedWal(filename)).busy).toBe(0);
    const after = await physicalDatabaseState(filename);
    expect(after.sizes['-wal']).toBe(0);
    expect(db.query('SELECT value FROM canonical').get().value).toBe('unchanged prefix ' + 'π'.repeat(10000));
  } finally {
    db.close();
  }
});

test('physical evidence is bounded metadata with individual canonical predicate failures and no raw content', () => {
  const secret = 'NOT_FOR_ARTIFACT_' + 'π🙂'.repeat(100000),
    snapshot = {
      runs: [{ id: 'run', status: 'running', error: secret }],
      messages: [{ id: 'assistant', role: 'assistant', lifecycleStatus: 'streaming', content: JSON.stringify(secret) }],
      batches: [],
    };
  const evidence = physicalFullSnapshotEvidence(snapshot, snapshot),
    encoded = JSON.stringify(evidence);
  expect(encoded.length).toBeLessThan(4096);
  expect(encoded).not.toContain('NOT_FOR_ARTIFACT');
  expect(evidence.assistantCount).toBe(1);
  expect(evidence.predicates.assistantFailed).toBe(false);
  expect(evidence.predicates.runError).toBe(false);
  expect(evidence.predicates.canonicalEqualsJournal).toBe(false);
  expect(evidence.assistants[0].content.bytes).toBe(Buffer.byteLength(secret));
  const huge = {
    runs: Array.from({ length: 1000 }, () => ({ id: 'x'.repeat(10000), status: 'y'.repeat(10000) })),
    messages: Array.from({ length: 1000 }, () => snapshot.messages[0]),
    batches: [],
  };
  const bounded = physicalFullSnapshotEvidence(huge);
  expect(JSON.stringify(bounded).length).toBeLessThan(16384);
  expect(bounded.omitted.assistants).toBe(992);
  expect(bounded.omitted.runs).toBe(992);
});

test('diagnostic digest field explicitly hashes the declared value rather than claiming a body digest', () => {
  const value = 'a'.repeat(64),
    e = physicalFullSnapshotEvidence({ runs: [], messages: [], batches: [{ id: 'b', body: '[]', digest: value, partIndexStart: 0, partIndexEnd: 0 }] });
  expect(e.batches[0].declaredDigestValueHashSha256).toBe(createHash('sha256').update(value).digest('hex'));
  expect(e.batches[0]).not.toHaveProperty('declaredDigestSha256');
});
