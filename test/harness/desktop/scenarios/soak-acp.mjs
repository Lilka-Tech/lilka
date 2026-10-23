import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { assertFileDatabaseOracle, sendTwoTurnsThroughUi } from './quality-smoke.mjs';

export function createSoakAcpScript(cycle) {
  if (!Number.isSafeInteger(cycle) || cycle < 1 || cycle > 60) throw new Error('SC32_ACP_CYCLE_INVALID');
  const turns = [1, 2].map((turn) => ({
    prompt: `SC32_ACP_CYCLE_${cycle}_TURN_${turn}`,
    expected: `SC32 ACP deterministic answer ${cycle}.${turn}`,
  }));
  return {
    turns,
    scenario: {
      version: 1,
      id: `SC32-acp-${cycle}`,
      turnSelection: 'prompt-matched',
      mode: 'cooperative',
      watchdogMs: 60000,
      turns: turns.map((turn) => ({ expectedUserMessage: turn.prompt, steps: [{ type: 'text', text: turn.expected }] })),
    },
  };
}

/** One independently owned, strictly scripted ACP per real-time soak cycle. */
export async function verifySoakAcpCycle(context, { cycle, modelFixture, onProcess, registerFixture }) {
  if (typeof onProcess !== 'function' || typeof registerFixture !== 'function') throw new Error('SC32_ACP_OWNERSHIP_REQUIRED');
  const { page, client, environment, signal, mark } = context;
  const { turns, scenario } = createSoakAcpScript(cycle);
  const workspace = path.join(environment.paths.workspaces, `soak-acp-${cycle}`);
  const directory = path.join(environment.root, `soak-acp-${cycle}`);
  await mkdir(workspace, { recursive: true });
  await mkdir(directory);
  const endpoint = await createAcpFixtureEndpoint({ directory, scenario, onProcess });
  let closePromise;
  const close = () => (closePromise ??= endpoint.stop());
  registerFixture({ close, events: endpoint.events });
  const evidence = { cycle, status: 'running', turns, fixtureOnly: true };
  const save = () => writeFile(path.join(environment.paths.artifacts, `soak-acp-${cycle}.json`), JSON.stringify(evidence, null, 2));
  const abort = () => {
    void close().catch(() => {});
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    signal?.throwIfAborted();
    await save();
    const seeded = await seedQualitySmoke({ client, workspace, modelFixture, acpFixture: endpoint });
    if (!seeded.acp) throw new Error('SC32_ACP_AGENT_NOT_CREATED');
    await sendTwoTurnsThroughUi({ page, client, projectId: seeded.projectId, conversationId: seeded.acp.conversationId, turns, signal, mark });
    evidence.durable = await assertFileDatabaseOracle(environment.env.LILKA_DATABASE_PATH, [{ conversationId: seeded.acp.conversationId, turns }]);
    endpoint.assertScriptComplete();
    if (endpoint.events.filter((event) => event.type === 'turn-complete' && !event.cancelled).length !== 2)
      throw new Error('SC32_ACP_COMPLETION_COUNT');
    evidence.acceptedSequence = endpoint.acceptedSequence;
    evidence.status = 'passed';
    return evidence;
  } catch (error) {
    evidence.status = 'failed';
    evidence.failure = error.message;
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    try {
      await close();
    } catch (error) {
      evidence.status = 'failed';
      evidence.failure = `SC32_ACP_CLEANUP:${error.message}`;
      throw error;
    } finally {
      evidence.events = endpoint.events;
      await save();
    }
  }
}
