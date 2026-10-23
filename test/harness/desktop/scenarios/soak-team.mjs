import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedTeamQualitySmoke } from '../fixtures/datasets/team-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { createParallelTeamQualitySmokeScenario } from './team-quality-smoke.mjs';

export function soakTeamWorkspaceName(minute) {
  if (![10, 30, 60].includes(minute)) throw new Error('SC32_TEAM_CHECKPOINT_INVALID');
  return `soak-team-minute-${minute}`;
}
/** Both campaign and outer cleanup await this same close, including rejected cleanup. */
export function ownSoakTeamFixture(fixture) {
  let closing;
  return { events: fixture.events, close: () => (closing ??= Promise.resolve().then(() => fixture.close())) };
}
/** Normal UI -> backend -> strict loopback provider -> SQLite four-worker checkpoint. */
export async function verifySoakTeamCheckpoint(context, { minute, registerFixture }) {
  const workspaceName = soakTeamWorkspaceName(minute);
  if (typeof registerFixture !== 'function') throw new Error('SC32_TEAM_OWNERSHIP_REQUIRED');
  const evidence = { minute, status: 'running', fixtureOnly: true, workspaceName };
  let owned;
  const save = () => writeFile(path.join(context.environment.paths.artifacts, `soak-team-${minute}.json`), JSON.stringify(evidence, null, 2));
  const abort = () => {
    void owned?.close().catch(() => {});
  };
  context.signal?.addEventListener('abort', abort, { once: true });
  try {
    context.signal?.throwIfAborted();
    await save();
    const scenario = createParallelTeamQualitySmokeScenario({
      workspaceName,
      seed: seedTeamQualitySmoke,
      createFixtures: async ({ scenario }) => {
        const modelFixture = await startModelFixture({ scenario });
        owned = ownSoakTeamFixture(modelFixture);
        registerFixture(owned);
        context.signal?.throwIfAborted();
        return { modelFixture };
      },
    });
    evidence.team = await scenario(context);
    evidence.status = 'passed';
    return evidence;
  } catch (error) {
    evidence.status = 'failed';
    evidence.failure = error.message;
    throw error;
  } finally {
    context.signal?.removeEventListener('abort', abort);
    try {
      await owned?.close();
    } catch (error) {
      evidence.status = 'failed';
      evidence.failure = `SC32_TEAM_CLEANUP:${error.message}`;
      throw error;
    } finally {
      evidence.events = owned?.events ?? [];
      await save();
    }
  }
}
