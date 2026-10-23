import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ownSoakTeamFixture, soakTeamWorkspaceName, verifySoakTeamCheckpoint } from './soak-team.mjs';
import { createParallelTeamQualitySmokeScenario } from './team-quality-smoke.mjs';

test('SC32 checkpoint names are unique, validated and traversal-free', () => {
  expect([10, 30, 60].map(soakTeamWorkspaceName)).toEqual(['soak-team-minute-10', 'soak-team-minute-30', 'soak-team-minute-60']);
  for (const minute of [0, 1, 11, 61, '10', NaN]) expect(() => soakTeamWorkspaceName(minute)).toThrow();
  for (const workspaceName of ['../escape', '/tmp/escape', '', 'a/b']) expect(() => createParallelTeamQualitySmokeScenario({ workspaceName })).toThrow();
});
test('SC32 inner and outer cleanup share a single awaited close and observable failure', async () => {
  let calls = 0,
    release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const owned = ownSoakTeamFixture({
    events: [],
    close: async () => {
      calls++;
      await gate;
    },
  });
  const first = owned.close(),
    second = owned.close();
  expect(first).toBe(second);
  await Promise.resolve();
  expect(calls).toBe(1);
  release();
  await Promise.all([first, second]);
  const failed = ownSoakTeamFixture({
    events: [],
    close: async () => {
      throw new Error('CLOSE_FAILED');
    },
  });
  await expect(failed.close()).rejects.toThrow('CLOSE_FAILED');
  await expect(failed.close()).rejects.toThrow('CLOSE_FAILED');
});
test('parallel factory preserves strict four-worker script and uses checkpoint-specific workspace before normal seed', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'soak-team-factory-'));
  try {
    const seen: string[] = [];
    for (const minute of [10, 30, 60]) {
      const scenario = createParallelTeamQualitySmokeScenario({
        workspaceName: soakTeamWorkspaceName(minute),
        createFixtures: async ({ scenario }: any) => {
          expect(scenario.dispatch).toBe('matched');
          expect(scenario.turns.filter((turn: any) => /^worker-\d$/.test(turn.id))).toHaveLength(4);
          expect(() => scenario.turns.find((turn: any) => turn.id === 'leader-synthesizes').expect.validate({ messages: [] })).toThrow(
            'TEAM_EXPECTED_TOOL_RESULT',
          );
          return { modelFixture: {} };
        },
        seed: async ({ workspace }: any) => {
          seen.push(workspace);
          throw new Error('NORMAL_SEED_BOUNDARY');
        },
      });
      await expect(
        scenario({ page: { evaluate: async () => {}, reload: async () => {} }, environment: { paths: { workspaces: directory } }, client: {} }),
      ).rejects.toThrow('NORMAL_SEED_BOUNDARY');
    }
    expect(new Set(seen).size).toBe(3);
    expect(seen.every((value) => path.dirname(value) === directory)).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('invalid checkpoint fails before fixture registration or app access', async () => {
  let registered = 0;
  await expect(verifySoakTeamCheckpoint({}, { minute: 11, registerFixture: () => registered++ })).rejects.toThrow('SC32_TEAM_CHECKPOINT_INVALID');
  expect(registered).toBe(0);
});
