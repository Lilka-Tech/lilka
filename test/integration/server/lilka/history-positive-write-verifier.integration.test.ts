import { expect, it } from 'bun:test';
import { verifyPositiveWrites } from '../../../scripts/history-positive-write-verifier';

const row = {
  id: 'new',
  backend: 'operational',
  status: 'completed',
  scopeType: 'user',
  scopeId: 'owner',
  taskId: 'task',
  batchId: 'batch',
  sourceIds: '["source"]',
};
const pair = () => [row, { ...row, id: 'new-2', backend: 'investigative' }];
it('requires new completed writes in both providers with exact authority and provenance', () => {
  expect(verifyPositiveWrites(new Set(['old']), [{ ...row, id: 'old' }, ...pair()], 'owner', 'source')).toEqual(pair());
  expect(() => verifyPositiveWrites(new Set(['new', 'new-2']), pair(), 'owner', 'source')).toThrow();
  expect(() => verifyPositiveWrites(new Set(), [row], 'owner', 'source')).toThrow();
  for (const override of [
    { status: 'unknown' },
    { status: 'failed' },
    { scopeId: 'other' },
    { scopeType: 'project' },
    { batchId: null },
    { taskId: '' },
    { sourceIds: '["other"]' },
    { sourceIds: '["source","other"]' },
    { sourceIds: null },
  ]) {
    expect(() => verifyPositiveWrites(new Set(), [{ ...row, ...override }, pair()[1]!], 'owner', 'source')).toThrow();
  }
});
