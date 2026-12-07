import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { transportCounterFixture, transportDiagnosticsFixture } from './resource-diagnostics-fixture.mjs';
import { assertQuotaTerminal, QUOTA_PREFIX, quotaFailureDiagnostic } from './storage-quota.mjs';

const correct = () => {
  const body = JSON.stringify([{ partIndex: 0, type: 'text', payload: { text: QUOTA_PREFIX } }]);
  return {
    error: 'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED',
    events: [{ type: 'accepted' }],
    resources: {
      streams: Object.fromEntries(
        Object.entries({
          aggregate: 32,
          channels: 8,
          conversationLive: 4,
          journal: 4,
          replay: 16,
          runRetention: 32,
          dialogue: 8,
          contextSource: 32,
          transport: 16,
          acpRawReader: 16,
        }).map(([stage, mib]) => [
          stage,
          {
            usedBytes: stage === 'aggregate' ? 8448 : 0,
            peakBytes: stage === 'aggregate' ? 8448 : 1,
            maxBytes: mib * 1024 * 1024,
            ...(stage === 'dialogue' ? { liveScopes: 0, liveQuestions: 0 } : {}),
            ...(stage === 'transport' ? transportCounterFixture() : {}),
          },
        ]),
      ),
      ...transportDiagnosticsFixture(),
      dialogueStorage: {
        status: 'available',
        logicalBytes: 128,
        logicalRows: 1,
        maxLogicalBytes: 64 * 1024 * 1024,
        maxLogicalRows: 100000,
        physicalFileQuota: false,
      },
      storage: {
        status: 'available',
        logicalBytes: 100,
        maxLogicalBytes: 256 * 1024,
        logicalRows: 2,
        maxLogicalRows: 1000000,
        physicalFileQuota: false,
      },
    },
    snapshot: {
      runs: [{ id: 'run', status: 'error', errorCode: 'internal_error' }],
      messages: [{ id: 'assistant', role: 'assistant', lifecycleStatus: 'failed', content: QUOTA_PREFIX }],
      batches: [{ id: 'batch', modelCallId: 'model', partIndexStart: 0, partIndexEnd: 0, body, digest: createHash('sha256').update(body).digest('hex') }],
    },
  };
};
test('SC19 oracle demands explicit quota failure, canonical committed prefix and no hidden second dispatch', () => {
  expect(assertQuotaTerminal(correct()).noRedispatch).toBe(true);
  const mutations = [
    (v: any) => (v.snapshot.runs[0].status = 'completed'),
    (v: any) => (v.error = 'provider error'),
    (v: any) => (v.snapshot.messages[0].content += 'uncommitted tail'),
    (v: any) => v.events.push({ type: 'accepted' }),
    (v: any) => (v.resources.storage.logicalBytes = 999999),
    (v: any) => (v.snapshot.batches[0].digest = 'forged'),
  ];
  for (const mutate of mutations) {
    const input = correct();
    mutate(input);
    expect(() => assertQuotaTerminal(input)).toThrow();
  }
});

test('SC19 failure diagnostics retain bounded evidence despite invalid digest and exact mismatch offsets', () => {
  const value = correct();
  value.snapshot.messages[0].content += '💚tail';
  const diagnostic = quotaFailureDiagnostic(value.snapshot);
  expect(diagnostic.divergence.utf16Offset).toBe(QUOTA_PREFIX.length);
  expect(diagnostic.messages[0].utf8Bytes).toBe(Buffer.byteLength(QUOTA_PREFIX + '💚tail'));
  expect(diagnostic.messages[0].sha256).not.toBe(diagnostic.journal.sha256);
  expect(diagnostic.divergence.canonicalWindow.length).toBeLessThanOrEqual(128);
  value.snapshot.batches[0].digest = 'forged';
  const broken = quotaFailureDiagnostic(value.snapshot);
  expect(broken.journalFailure).toContain('DIGEST_MISMATCH');
  expect(broken.runs).toHaveLength(1);
  expect(broken.messages[0].sha256).toBe(diagnostic.messages[0].sha256);
  expect(broken.batches[0].actualDigest).not.toBe('forged');
  const range = correct();
  range.snapshot.batches[0].partIndexStart = 2;
  expect(quotaFailureDiagnostic(range.snapshot).journalFailure).toContain('RANGE_MISMATCH');
});
