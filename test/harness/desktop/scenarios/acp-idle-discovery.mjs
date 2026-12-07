import { acpBusinessPids, assertCompletedReadinessProbe } from './acp-local-closure.mjs';
export async function verifyExplicitIdleDiscovery(context, { seed, fixture, observeIdleMs = 1500 }) {
  const { page, signal } = context;
  const route = `#/projects/${seed.projectId}/work?conversation=${seed.conversationId}`;
  await page.evaluate((value) => {
    location.hash = value;
  }, route);
  await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 30000 });
  const action = page.getByRole('button', {
    name: /^(Load options|Carregar opções)$/i,
  });
  await action.waitFor({ state: 'visible', timeout: 10000 });
  const forbidden = () => fixture.events.filter((e) => e.type === 'ready' || e.type === 'lifecycle-request' || e.type === 'request');
  const deadline = performance.now() + observeIdleMs;
  while (performance.now() < deadline) {
    signal?.throwIfAborted();
    if (forbidden().length) throw Error('ACP_IDLE_OPENING_SPAWNED');
    await new Promise((r) => setTimeout(r, 100));
  }
  if (fixture.owned.size !== 0) throw Error('ACP_IDLE_OPENING_OWNED_CHILD');
  await action.click();
  await fixture.waitForEvent((e) => e.type === 'ready', 30000);
  const mode = page.getByRole('combobox', { name: /^(Mode|Modo)$/i }).first();
  await mode.waitFor({ state: 'visible', timeout: 30000 });
  const probe = await assertCompletedReadinessProbe(fixture);
  const sample = await context.observeResources();
  if (sample.status !== 'available' || sample.processes.some((p) => p.pid === probe.pid)) throw Error('ACP_READINESS_PROBE_EXIT_NOT_CONFIRMED');
  const businessPids = acpBusinessPids(fixture);
  const counts = Object.fromEntries(
    ['initialize', 'session/new'].map((method) => [
      method,
      fixture.lifecycleSequence.filter((e) => businessPids.includes(e.pid) && e.method === method).length,
    ]),
  );
  if (counts.initialize !== 1 || counts['session/new'] !== 1 || businessPids.length !== 1)
    throw Error(`ACP_EXPLICIT_DISCOVERY_COUNTS:${JSON.stringify(counts)}`);
  const options = await mode.locator('option').evaluateAll((nodes) => nodes.map((n) => ({ value: n.value, label: n.textContent })));
  if (!options.some((o) => o.value === 'fixture')) throw Error('ACP_EXPLICIT_DISCOVERY_MODE_MISSING');
  if ((await action.count()) !== 0) throw Error('ACP_IDLE_ACTION_REMAINED_READY');
  return {
    status: 'passed',
    idleObservedMs: observeIdleMs,
    openingSpawnCount: 0,
    explicitSpawnCount: 2,
    readinessProbe: probe,
    warmSpawnCount: 1,
    lifecycle: counts,
    modeOptions: options,
  };
}

/** Opening a new scope after a manual discovery must consume that authority. */
export async function verifyColdScopeSwitch(context, { seed, fixture, observeIdleMs = 1500 }) {
  const { acpProviderWorkIdentity } = await import('../fixtures/datasets/acp-local-seed.mjs');
  const { navigate, idle } = await import('./acp-local-ui.mjs');
  const conversationId = await seed.conversation('unrequested-scope-B');
  const before = acpProviderWorkIdentity(fixture.events);
  await navigate(context.page, { ...seed, conversationId });
  await context.page.getByRole('button', { name: /^(Load options|Carregar opções)$/i }).waitFor({ state: 'visible', timeout: 10000 });
  await idle(context, observeIdleMs);
  if (acpProviderWorkIdentity(fixture.events) !== before) throw Error('ACP_SCOPE_SWITCH_SPECULATIVE_PROVIDER_WORK');
  return { status: 'passed', id: 'manual-A-does-not-authorize-B', observedMs: observeIdleMs, newProviderWork: 0 };
}
