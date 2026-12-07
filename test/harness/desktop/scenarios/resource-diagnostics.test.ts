import { expect, test } from 'bun:test';
import { assertDialogueResourcesSettled, assertGenerationResourceDiagnostics, assertTransportResourcesSettled } from './resource-diagnostics.mjs';
import { transportCounterFixture, transportDiagnosticsFixture } from './resource-diagnostics-fixture.mjs';

const valid = () => ({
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
        usedBytes: stage === 'aggregate' ? 8448 : 1,
        peakBytes: stage === 'aggregate' ? 8449 : 2,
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
  storage: { status: 'available', logicalBytes: 2, logicalRows: 1, maxLogicalBytes: 3, maxLogicalRows: 3, physicalFileQuota: false },
});
test('measured stage/storage oracle rejects unavailable, overflow, invalid and physical quota claims', () => {
  expect(assertGenerationResourceDiagnostics(valid())).toEqual(valid());
  for (const value of [undefined, {}, { ...valid(), storage: { status: 'unavailable' } }])
    expect(() => assertGenerationResourceDiagnostics(value)).toThrow('UNAVAILABLE');
  for (const stage of Object.keys(valid().streams)) {
    const missing = valid();
    delete missing.streams[stage];
    expect(() => assertGenerationResourceDiagnostics(missing)).toThrow(`GENERATION_RESOURCE_COUNTER_INVALID:${stage}`);
    for (const wrong of [
      { usedBytes: valid().streams[stage].peakBytes + 1 },
      { peakBytes: valid().streams[stage].maxBytes + 1 },
      { maxBytes: 64 * 1024 * 1024 },
      { maxBytes: NaN },
      { usedBytes: -1 },
      { usedBytes: 1.2 },
    ]) {
      const value = valid();
      Object.assign(value.streams[stage], wrong);
      expect(() => assertGenerationResourceDiagnostics(value)).toThrow('COUNTER_INVALID');
    }
  }
  for (const wrong of [{ logicalBytes: 4 }, { logicalRows: 4 }, { maxLogicalBytes: 0 }, { logicalRows: NaN }, { physicalFileQuota: true }]) {
    const value = valid();
    Object.assign(value.storage, wrong);
    expect(() => assertGenerationResourceDiagnostics(value)).toThrow();
  }
});

test('dialogue metrics reject missing storage, global scope/question overflow and retained leases after terminal', () => {
  const unexpected = valid();
  unexpected.streams.dialogue.payload = 'forbidden';
  expect(() => assertGenerationResourceDiagnostics(unexpected)).toThrow('RAW_PAYLOAD');
  const settled = valid();
  Object.assign(settled.streams.dialogue, { usedBytes: 0, liveScopes: 0, liveQuestions: 0 });
  expect(assertDialogueResourcesSettled(settled)).toEqual(settled);
  for (const key of ['liveScopes', 'liveQuestions'])
    for (const invalid of [-1, 1.5, 1025, NaN]) {
      const value = valid();
      value.streams.dialogue[key] = invalid;
      expect(() => assertGenerationResourceDiagnostics(value)).toThrow('DIALOGUE_COUNTER_INVALID');
    }
  for (const field of ['usedBytes', 'liveScopes', 'liveQuestions']) {
    const value = structuredClone(settled);
    value.streams.dialogue[field] = 1;
    expect(() => assertDialogueResourcesSettled(value)).toThrow('NOT_SETTLED');
  }
  for (const changes of [
    { status: 'unavailable' },
    { logicalBytes: 64 * 1024 * 1024 + 1 },
    { logicalRows: 100001 },
    { maxLogicalBytes: 1 },
    { maxLogicalRows: 1 },
    { physicalFileQuota: true },
    { payload: 'forbidden' },
  ]) {
    const value = valid();
    Object.assign(value.dialogueStorage, changes);
    expect(() => assertGenerationResourceDiagnostics(value)).toThrow();
  }
});

test('quiet transport preserves observer and native connection credit but rejects every unrelated owner or packet', () => {
  expect(assertTransportResourcesSettled(valid())).toEqual(valid());
  for (const mutation of [
    (value: ReturnType<typeof valid>) => {
      Object.assign(value, { observerRequest: null });
    },
    (value: ReturnType<typeof valid>) => {
      value.streams.transport.owners = 2;
      value.streams.transport.activeResultOwners = 1;
    },
    (value: ReturnType<typeof valid>) => {
      value.streams.transport.queuedPackets = 1;
    },
    (value: ReturnType<typeof valid>) => {
      value.streams.transport.usedBytes++;
      value.streams.transport.peakBytes++;
    },
    (value: ReturnType<typeof valid>) => {
      value.streams.transport.liveConnectionMetadataBytes = 0;
    },
    (value: ReturnType<typeof valid>) => {
      value.backendProcessMemory.rss = NaN;
    },
  ]) {
    const value = valid();
    mutation(value);
    expect(() => assertTransportResourcesSettled(value)).toThrow();
  }
});
