import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { sameCurationAuthority } from '@/server/lilka/memories/domain/history.types';

test('authority equality ignores key order but rejects extra fields and changed ownership/binding', () => {
  const principalId = randomUUID(),
    batchId = randomUUID(),
    deletionId = randomUUID(),
    writeId = randomUUID(),
    leaseToken = randomUUID();
  const left = { principalId, target: { type: 'user', id: principalId }, batchId, policyVersion: 1, leaseToken, reassessment: { deletionId, writeId } };
  const right = { reassessment: { writeId, deletionId }, leaseToken, policyVersion: 1, batchId, target: { id: principalId, type: 'user' }, principalId };
  expect(sameCurationAuthority(left, right)).toBe(true);
  expect(sameCurationAuthority(left, { ...right, extra: 'ignored?' })).toBe(false);
  expect(sameCurationAuthority(left, { ...right, target: { ...right.target, projectId: randomUUID() } })).toBe(false);
  expect(sameCurationAuthority(left, { ...right, principalId: randomUUID() })).toBe(false);
  expect(sameCurationAuthority(left, { ...right, reassessment: { ...right.reassessment, writeId: randomUUID() } })).toBe(false);
  expect(sameCurationAuthority(left, { ...right, leaseToken: randomUUID() })).toBe(false);
  expect(sameCurationAuthority(null, null)).toBe(false);
});
