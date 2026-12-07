import { expect, test } from 'bun:test';
import { verifyLocalFrontendCampaign } from './frontend-local-campaigns.mjs';
import { assertExactReplaySuffix, replayCursor } from './replay-intralot.mjs';
import { assertPairedCancellation, pairedTeamScript } from './team-paired-cancel.mjs';

test('paired cancellation rejects redispatch, foreign hierarchy and mutated terminal receipt', () => {
  const before = {
      ids: ['p', 'l', 'w'],
      users: [{ id: 'u' }],
      receipts: [
        { id: 'a', receipt: { receiptId: 'r1', executionStatus: 'processing' } },
        { id: 'b', receipt: { receiptId: 'r2', executionStatus: 'processing' } },
      ],
    },
    after = structuredClone(before);
  after.receipts.forEach((row) => (row.receipt.executionStatus = 'cancelled'));
  const events = [
    ...['parent-delegates', 'leader-delegates', 'worker-finishes'].map((turnId) => ({ type: 'accepted', turnId })),
    { type: 'cancelled', turnId: 'worker-finishes' },
  ];
  expect(assertPairedCancellation(before, after, events)).toBe(true);
  for (const mutation of [
    (x: any) => (x.ids[1] = 'foreign'),
    (x: any) => (x.receipts[0].receipt.receiptId = 'foreign'),
    (x: any) => (x.receipts[1].receipt.executionStatus = 'processing'),
  ]) {
    const changed = structuredClone(after);
    mutation(changed);
    expect(() => assertPairedCancellation(before, changed, events)).toThrow();
  }
  expect(() => assertPairedCancellation(before, after, [...events, { type: 'accepted', turnId: 'leader-synthesizes' }])).toThrow('REDISPATCH');
  const script = pairedTeamScript({ prompt: 'p', objective: 'o', task: 't', worker: 'w', leader: 'l', final: 'f' }, true);
  expect(script.turns.find((row: any) => row.id === 'worker-finishes')?.expectedOutcome).toBe('cancelled');
  expect(script.turns).toHaveLength(5);
});
test('partIndex replay checks exact suffix, rejects duplicate and skipped IDs', () => {
  const cursor = replayCursor({ cursor: { executionId: 'epoch', sequence: 7, partIndex: 2 } }),
    page = { events: [{ cursor: { executionId: 'epoch', sequence: 7, partIndex: 3 } }, { cursor: { executionId: 'epoch', sequence: 7, partIndex: 4 } }] };
  expect(assertExactReplaySuffix(page, cursor, ['epoch:7:3', 'epoch:7:4'])).toHaveLength(2);
  for (const bad of [
    { events: [page.events[0], page.events[0]] },
    { events: [page.events[1]] },
    { events: [{ cursor: { executionId: 'foreign', sequence: 7, partIndex: 3 } }] },
  ])
    expect(() => assertExactReplaySuffix(bad, cursor, ['epoch:7:3', 'epoch:7:4'])).toThrow();
});
test('unimplemented local campaign never returns a green receipt', async () => {
  await expect(verifyLocalFrontendCampaign({} as any, () => {}, { campaign: 'missing' })).rejects.toThrow('NOT_IMPLEMENTED');
});

test('mixed and grant fixture directories support actual environment shape and reject scope traversal', async () => {
  const { ownedFixtureDirectory } = await import('./local-campaign-utils.mjs');
  const { readFile } = await import('node:fs/promises');
  const environment = {
    root: '/private/tmp/owned-h01',
    paths: {
      home: '/private/tmp/owned-h01/home',
      data: '/private/tmp/owned-h01/data',
      workspaces: '/private/tmp/owned-h01/workspaces',
      artifacts: '/private/tmp/owned-h01/artifacts',
    },
  };
  for (const [name, folder] of [
    ['long-mixed-details', 'mixed-native'],
    ['delegation-grants', 'delegation-grants'],
  ]) {
    expect(ownedFixtureDirectory(environment, folder)).toBe(`/private/tmp/owned-h01/fixtures/${folder}`);
    const source = await readFile(new URL(`./${name}.mjs`, import.meta.url), 'utf8');
    expect(source).not.toContain('environment.paths.fixtures');
    expect(source).toContain(`ownedFixtureDirectory(environment,'${folder}')`);
  }
  for (const name of ['../escape', '/absolute', 'a/b', '']) expect(() => ownedFixtureDirectory(environment, name)).toThrow('PRIVATE_ROOT_REQUIRED');
  expect(() => ownedFixtureDirectory({ paths: {} }, 'valid')).toThrow('PRIVATE_ROOT_REQUIRED');
});
