import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { boundedErrorDiagnostic } from '../runner/error-diagnostic.mjs';
import { acpBusinessPids, assertCompletedReadinessProbe } from './acp-local-closure.mjs';
import { assertFixtureExited, until } from './acp-local-ui.mjs';

const prompt = 'CAPACITY_HELD';
/** Public start returns runId; database/query projection ids are a different contract. */
export function requireStartedRunId(response) {
  if (typeof response?.runId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(response.runId))
    throw Error('ACP_CAPACITY_START_RESPONSE_RUN_ID_REQUIRED');
  return response.runId;
}

async function create(context, registerFixture, label) {
  const directory = path.join(context.environment.root, label);
  await mkdir(directory, { recursive: true });
  const fixture = await createAcpFixtureEndpoint({
    directory,
    ownershipMode: 'external-supervisor',
    externalOwnership: {
      environment: context.environment,
      isolation: context.isolation,
    },
    scenario: {
      readinessProbe: label.includes('idle-warm') || label.startsWith('warm4') ? { maxPrompts: 1 } : undefined,
      version: 1,
      id: label,
      lifetimeProfile: 'capacity-cancel',
      watchdogMs: 120000,
      turnSelection: 'prompt-matched',
      turns: [
        {
          expectedUserMessage: prompt,
          steps: [
            { type: 'barrier', name: 'hold-capacity' },
            { type: 'text', text: 'CAPACITY_RELEASED' },
          ],
        },
      ],
    },
  });
  registerFixture(fixture);
  const workspace = path.join(context.environment.paths.workspaces, label);
  await mkdir(workspace, { recursive: true });
  const seed = await seedAcpLocal({
    client: context.client,
    workspace,
    fixture,
    label,
  });
  return { fixture, seed };
}
const snapshot = async (context, id) =>
  context.client.messageRouter.queryConversationGenerationRun.query({
    runId: id,
  });
export async function verifyCapacity(context, registerFixture, { kind }) {
  if (!['warm4', 'direct8'].includes(kind)) throw Error('EXPLICIT_CAPACITY_LANE_REQUIRED');
  const count = 4,
    expectedChildren = kind === 'warm4' ? 4 : 8,
    owners = [],
    runs = [],
    warmIds = [];
  let extra, capacity, result, primaryError;
  const report = { status: 'running', kind, expectedChildren, progress: [] };
  const save = () => writeFile(path.join(context.environment.paths.artifacts, `acp-capacity-${kind}.json`), JSON.stringify(report, null, 2));
  const checkpoint = async (stage, details = {}) => {
    report.stage = stage;
    if (report.progress.length >= 32) throw Error('ACP_CAPACITY_PROGRESS_BUDGET');
    report.progress.push({ stage, ...details });
    await save();
  };
  await checkpoint('starting');
  try {
    // Four idle warm children consume process slots without inference leases; direct fifth therefore reaches manager under admission8.
    if (kind === 'direct8')
      for (let i = 0; i < 4; i++) {
        const owner = await create(context, registerFixture, `direct8-idle-warm-${i}`);
        owners.push(owner);
        const warm = await context.client.acpRouter.ensureWarmSession.mutate(owner.seed.scope(owner.seed.conversationId));
        warmIds.push(warm.warmSessionId);
        await checkpoint('warm-ready', {
          warmSessionId: warm.warmSessionId,
          providerId: owner.seed.providerId,
          probePids: owner.fixture.probeSequence.map((e) => e.pid),
        });
        if (owner.fixture.acceptedSequence.length) throw Error('DIRECT_CAP_IDLE_WARM_PROMPTED');
      }
    for (let i = 0; i < count; i++) {
      const owner = await create(context, registerFixture, `${kind}-${i}`);
      owners.push(owner);
      let warmSessionId;
      if (kind === 'warm4') {
        const warm = await context.client.acpRouter.ensureWarmSession.mutate(owner.seed.scope(owner.seed.conversationId));
        warmSessionId = warm.warmSessionId;
        warmIds.push(warmSessionId);
      }
      const run = await context.client.messageRouter.startConversationGeneration.mutate({
        conversationId: owner.seed.conversationId,
        agentId: owner.seed.agentId,
        userPrompt: prompt,
        ...(warmSessionId ? { warmSessionId } : {}),
      });
      const runId = requireStartedRunId(run);
      runs.push(runId);
      // Only4active inferences are held; next direct attempt has admission capacity and can reach process cap8.
      await owner.fixture.waitForEvent((e) => e.type === 'barrier' && e.name === 'hold-capacity', 15000);
      await checkpoint('inference-held', { runId, providerId: owner.seed.providerId, businessPids: acpBusinessPids(owner.fixture) });
    }
    const probes = await Promise.all(owners.filter((o) => o.fixture.probeSequence.length).map((o) => assertCompletedReadinessProbe(o.fixture)));
    const sample = await context.observeResources();
    if (sample.status !== 'available') throw Error('CAPACITY_OWNERSHIP_UNAVAILABLE');
    if (probes.length !== 4 || probes.some((probe) => sample.processes.some((p) => p.pid === probe.pid))) throw Error('CAPACITY_PROBE_EXIT_NOT_CONFIRMED');
    const held = owners.flatMap((o) => acpBusinessPids(o.fixture));
    await checkpoint('capacity-observation', {
      businessPids: held,
      probePids: probes.map((p) => p.pid),
      observedFixturePids: sample.processes.filter((p) => owners.some((o) => o.fixture.owned.has(p.pid))).map((p) => p.pid),
    });
    if (held.length !== expectedChildren || new Set(held).size !== expectedChildren || !held.every((pid) => sample.processes.some((p) => p.pid === pid)))
      throw Error('CAPACITY_CHILDREN_NOT_ACTUALLY_ALIVE');
    await checkpoint('overflow-attempt');
    extra = await create(context, registerFixture, `${kind}-overflow`);
    if (kind === 'warm4') {
      let error;
      try {
        await context.client.acpRouter.ensureWarmSession.mutate(extra.seed.scope(extra.seed.conversationId));
      } catch (e) {
        error = e;
      }
      if (!String(error?.message).includes('ACP_WARM_POOL_CAPACITY')) throw Error('WARM_POOL_EXACT_CAPACITY_ERROR_REQUIRED');
      capacity = 'ACP_WARM_POOL_CAPACITY';
    } else {
      const ninth = await context.client.messageRouter.startConversationGeneration.mutate({
        conversationId: extra.seed.conversationId,
        agentId: extra.seed.agentId,
        userPrompt: prompt,
      });
      const ninthRunId = requireStartedRunId(ninth);
      runs.push(ninthRunId);
      const failed = await until(
        async () => {
          const r = await snapshot(context, ninthRunId);
          return ['completed', 'error', 'cancelled'].includes(r.status) ? r : null;
        },
        context.signal,
        15000,
      );
      if (failed.status !== 'error' || !String(failed.error).includes('ACP_PROCESS_CAPACITY')) throw Error('DIRECT_EXACT_CAPACITY_ERROR_REQUIRED');
      capacity = 'ACP_PROCESS_CAPACITY';
    }
    if (extra.fixture.owned.size || extra.fixture.events.some((e) => e.type === 'ready')) throw Error('CAPACITY_OVERFLOW_SPAWNED');
    result = {
      status: 'passed',
      kind,
      capacity,
      actualLivingChildren: expectedChildren,
      idleWarmChildren: kind === 'direct8' ? 4 : 0,
      activeInferenceChildren: 4,
      overflowSpawnCount: 0,
      readinessProbes: probes,
      transientPeakInterpretation:
        'Readiness probe exists only while establishing each idle warm child; alive process cap observation excludes exited probes, never their work.',
    };
  } catch (error) {
    primaryError = error;
  }
  const cleanupErrors = [];
  const collect = (results) => {
    for (const result of results) if (result.status === 'rejected') cleanupErrors.push(result.reason);
  };
  collect(
    await Promise.allSettled(
      runs.map((id) =>
        context.client.messageRouter.cancelConversationGeneration.mutate({
          runId: id,
        }),
      ),
    ),
  );
  for (const owner of owners)
    try {
      owner.fixture.control('release', { name: 'hold-capacity' });
    } catch (error) {
      cleanupErrors.push(error);
    }
  collect(
    await Promise.allSettled(
      warmIds.map((id) =>
        context.client.acpRouter.releaseWarmSession.mutate({
          warmSessionId: id,
        }),
      ),
    ),
  );
  collect(await Promise.allSettled(owners.map((owner) => assertFixtureExited({ ...context, signal: undefined }, owner.fixture))));
  const finalError =
    primaryError || cleanupErrors.length
      ? new AggregateError([...(primaryError ? [primaryError] : []), ...cleanupErrors], 'ACP_CAPACITY_OR_CLEANUP_FAILED')
      : undefined;
  report.status = finalError ? 'failed' : 'passed';
  report.result = result;
  report.failure = finalError ? boundedErrorDiagnostic(finalError) : undefined;
  try {
    await save();
  } catch (error) {
    cleanupErrors.push(error);
  }
  if (primaryError || cleanupErrors.length)
    throw new AggregateError([...(primaryError ? [primaryError] : []), ...cleanupErrors], 'ACP_CAPACITY_OR_CLEANUP_FAILED');
  return result;
}
