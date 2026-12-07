import { expect, test } from 'bun:test';
import {
  admittedLanguageModel,
  admittedRouterParticipant,
  ExecutionAdmission,
  markRouterAdmissionBoundary,
  runAdmittedRouterOperation,
} from '@/server/lilka/messages/domain/services/execution-admission';

test('concurrent composite continuations retain distinct ALS team/admission owners and concrete provider keys', async () => {
  const one = new ExecutionAdmission({
      desktop: 1,
      team: 1,
      provider: 1,
      queued: 8,
    }),
    two = new ExecutionAdmission({
      desktop: 1,
      team: 1,
      provider: 1,
      queued: 8,
    });
  const observations: any[] = [];
  const concrete = admittedRouterParticipant(
    {
      async doGenerate() {
        observations.push({ one: one.snapshot(), two: two.snapshot() });
        await Promise.resolve();
        return { content: [] };
      },
    },
    { team: 'fallback', provider: 'real-provider' },
  );
  const composite = markRouterAdmissionBoundary({
    async doGenerate() {
      await new Promise((r) => setTimeout(r, 2));
      await concrete.doGenerate();
      await runAdmittedRouterOperation({ team: 'fallback', provider: 'closed-provider' }, async () => {
        observations.push({ one: one.snapshot(), two: two.snapshot() });
      });
      return { content: [] };
    },
  });
  await Promise.all([
    admittedLanguageModel(composite, { team: 'first', provider: 'outer' }, one).doGenerate(),
    admittedLanguageModel(composite, { team: 'second', provider: 'outer' }, two).doGenerate(),
  ]);
  expect(observations).toHaveLength(4);
  for (const row of observations) {
    expect(row.one.teams).not.toHaveProperty('second');
    expect(row.two.teams).not.toHaveProperty('first');
    expect(row.one.providers).not.toHaveProperty('outer');
    expect(row.two.providers).not.toHaveProperty('outer');
  }
  expect(observations.some((row) => row.one.teams.first === 1 && row.one.providers['real-provider'] === 1)).toBe(true);
  expect(observations.some((row) => row.two.teams.second === 1 && row.two.providers['closed-provider'] === 1)).toBe(true);
  expect(one.snapshot().running).toBe(0);
  expect(two.snapshot().running).toBe(0);
});
