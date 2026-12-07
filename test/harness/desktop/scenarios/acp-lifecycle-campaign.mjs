import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { verifyCapacity } from './acp-capacity-campaign.mjs';
import { verifyColdScopeSwitch, verifyExplicitIdleDiscovery } from './acp-idle-discovery.mjs';
import { acpBusinessPids, makeAcpLocalScenario, proveWarmFingerprintInvalidation, proveWarmReuseAndIdleExpiry } from './acp-local-closure.mjs';
import { assertFixtureExited, completed, idle, submit, until } from './acp-local-ui.mjs';

async function fixture(context, registerFixture, kind) {
  const directory = path.join(context.environment.root, `local-${kind}`);
  await mkdir(directory, { recursive: true });
  const f = await createAcpFixtureEndpoint({
    directory,
    scenario: makeAcpLocalScenario(kind),
    ownershipMode: 'external-supervisor',
    externalOwnership: {
      environment: context.environment,
      isolation: context.isolation,
    },
  });
  registerFixture(f);
  return f;
}
export async function verifyAcpLifecycleCampaign(context, registerFixture) {
  const result = {
    status: 'running',
    tier: 'actual-packaged-private-normal-api',
    cases: [],
  };
  const save = () => writeFile(path.join(context.environment.paths.artifacts, 'acp-lifecycle-progress.json'), JSON.stringify(result, null, 2));
  const record = async (value) => {
    result.cases.push(value);
    await save();
  };
  await save();
  const noisy = await fixture(context, registerFixture, 'stderr');
  const workspace = path.join(context.environment.paths.workspaces, 'continuous');
  await mkdir(workspace, { recursive: true });
  const seed = await seedAcpLocal({
    client: context.client,
    workspace,
    fixture: noisy,
    label: 'Continuous diagnostics',
  });
  await record(await verifyExplicitIdleDiscovery(context, { seed, fixture: noisy }));
  const pid = acpBusinessPids(noisy)[0];
  await submit(context, seed, 'LOCAL_STDERR_ONE');
  await completed(context, seed, [{ prompt: 'LOCAL_STDERR_ONE', expected: 'NOISY_ONE' }]);
  await noisy.waitForEvent((e) => e.type === 'stderr-stream-complete', 30000);
  for (const [prompt, expected] of [
    ['LOCAL_STDERR_TWO', 'NOISY_TWO'],
    ['LOCAL_STDERR_QUIET', 'QUIET_THREE'],
  ]) {
    await submit(context, seed, prompt);
    await completed(context, seed, [
      { prompt: 'LOCAL_STDERR_ONE', expected: 'NOISY_ONE' },
      ...(prompt === 'LOCAL_STDERR_QUIET' ? [{ prompt: 'LOCAL_STDERR_TWO', expected: 'NOISY_TWO' }] : []),
      { prompt, expected },
    ]);
  }
  if (
    acpBusinessPids(noisy).length !== 1 ||
    ![...noisy.owned.keys()].includes(pid) ||
    noisy.lifecycleSequence.filter((e) => acpBusinessPids(noisy).includes(e.pid) && e.method === 'initialize').length !== 1
  )
    throw Error('CONTINUOUS_STDERR_CONNECTION_NOT_REUSED');
  noisy.assertScriptComplete();
  await record({
    id: 'continuous-ui-three-turns',
    status: 'passed',
    samePid: pid,
    diagnosticRingExactCounters: 'separate-real-adapter-contract-required',
  });
  const fp = await proveWarmFingerprintInvalidation({
    client: context.client,
    scope: seed.scope(seed.conversationId),
    fixture: noisy,
  });
  await until(async () => {
    const s = await context.observeResources();
    if (s.status !== 'available') throw Error('OWNERSHIP_UNAVAILABLE');
    return !s.processes.some((p) => p.pid === fp.oldPid);
  }, context.signal);
  await record({
    ...fp,
    status: 'passed',
    requiresExitConfirmation: false,
    exitConfirmed: true,
  });
  await context.client.acpRouter.releaseWarmSession.mutate({
    warmSessionId: fp.after,
  });
  await assertFixtureExited(context, noisy);
  await record(await verifyColdScopeSwitch(context, { seed, fixture: noisy }));
  const ttl = await fixture(context, registerFixture, 'warm-ttl');
  const ttlWorkspace = path.join(context.environment.paths.workspaces, 'ttl');
  await mkdir(ttlWorkspace, { recursive: true });
  const ttlSeed = await seedAcpLocal({
    client: context.client,
    workspace: ttlWorkspace,
    fixture: ttl,
    label: 'Natural idle expiry',
  });
  await record(
    await proveWarmReuseAndIdleExpiry({
      client: context.client,
      scope: ttlSeed.scope(ttlSeed.conversationId),
      fixture: ttl,
      signal: context.signal,
      observeOwned: () => context.observeResources(),
    }),
  );
  await assertFixtureExited(context, ttl);
  await record(await verifyCapacity(context, registerFixture, { kind: 'warm4' }));
  await record(await verifyCapacity(context, registerFixture, { kind: 'direct8' }));
  result.contractDependencies = [
    'real-adapter-continuous-Unicode-tail',
    'Nest-close-bridge-await-and-failure',
    'TERM-resistant-grandchild-existing-owned-contract',
  ];
  result.status = 'passed';
  await save();
  return result;
}
