import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { hasReassessmentResumeConsent } from '@/server/lilka/memories/domain/reassessment-resume-consent';

it('requires an exact explicit grant and never schedules legacy or uncertain reassessments', () => {
  const principalId = randomUUID(),
    id = randomUUID();
  const batch = {
    id,
    batchKey: 'synthetic-batch-key',
    state: 'pending',
    authority: {
      principalId,
      batchId: id,
      target: { type: MemoryStoreScopeType.USER, id: principalId },
      policyVersion: 2,
      capturePolicyVersion: 3,
      reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
    },
  };
  expect(hasReassessmentResumeConsent(batch, principalId)).toBe(false);
  const granted = {
    ...batch,
    reassessmentResumeConsent: {
      version: 1,
      principalId,
      batchId: id,
      batchKey: batch.batchKey,
      policyVersion: 2,
      capturePolicyVersion: 3,
      authorizedAt: new Date().toISOString(),
    },
  };
  expect(hasReassessmentResumeConsent(granted, principalId)).toBe(true);
  for (const state of ['running', 'unknown', 'partial', 'failed', 'completed', 'cancelled']) {
    expect(hasReassessmentResumeConsent({ ...granted, state }, principalId)).toBe(false);
  }
  for (const patch of [
    { principalId: randomUUID() },
    { batchId: randomUUID() },
    { batchKey: 'changed' },
    { policyVersion: 4 },
    { capturePolicyVersion: 4 },
    { version: 2 },
    { authorizedAt: 'invalid' },
    { extra: true },
  ]) {
    expect(hasReassessmentResumeConsent({ ...granted, reassessmentResumeConsent: { ...granted.reassessmentResumeConsent, ...patch } }, principalId)).toBe(
      false,
    );
  }
  expect(hasReassessmentResumeConsent(granted, randomUUID())).toBe(false);
  expect(hasReassessmentResumeConsent({ ...granted, authority: { ...batch.authority, reassessment: undefined } }, principalId)).toBe(false);
});
