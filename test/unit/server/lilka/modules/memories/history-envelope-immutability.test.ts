import { expect, it } from 'bun:test';
import { assertHistoryCurationEnvelopeUnchanged as check } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { CurationAuthoritySchema } from '@/server/lilka/memories/domain/history.types';
import { randomUUID } from 'node:crypto';

it('requires personal curation ownership to match the responsible principal', () => {
  const principalId = randomUUID();
  const authority = { principalId, batchId: randomUUID(), policyVersion: 1, target: { type: 'user', id: principalId } };
  expect(CurationAuthoritySchema.safeParse(authority).success).toBe(true);
  expect(CurationAuthoritySchema.safeParse({ ...authority, target: { type: 'user', id: randomUUID() } }).success).toBe(false);
  // Project IDs are distinct identities; service-level project authorization is
  // still mandatory and is not granted by this structural contract.
  expect(CurationAuthoritySchema.safeParse({ ...authority, target: { type: 'project', id: randomUUID() } }).success).toBe(true);
});

it('preserves curator envelopes while accepting omitted fields and equivalent JSON object order', () => {
  const previous = { curation: { principalId: 'owner', target: { type: 'user', id: 'owner' }, policyVersion: 1 } };
  expect(() => check(previous, undefined)).not.toThrow();
  expect(() => check(previous, { curation: { policyVersion: 1, target: { id: 'owner', type: 'user' }, principalId: 'owner' } })).not.toThrow();
  expect(() => check(previous, null)).toThrow('immutable');
  expect(() => check(null, previous)).toThrow('immutable');
  expect(() => check(previous, { curation: { ...previous.curation, policyVersion: 2 } })).toThrow('immutable');
  expect(() => check(null, null)).not.toThrow();
});

it('rejects mutation or removal of an approved stage snapshot', () => {
  const principalId = randomUUID();
  const binding = { stepId: randomUUID(), agencyId: randomUUID(), stage: 'classify' };
  const curation = { principalId, batchId: randomUUID(), policyVersion: 1,
    target: { type: 'user', id: principalId }, stageBindings: [binding] };
  expect(() => check({ curation }, { curation: structuredClone(curation) })).not.toThrow();
  expect(() => check({ curation }, { curation: { ...curation, stageBindings: [{ ...binding, stage: 'operational' }] } })).toThrow('immutable');
  expect(() => check({ curation }, { curation: { ...curation, stageBindings: undefined } })).toThrow('immutable');
});
