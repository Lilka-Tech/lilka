import { performance } from 'node:perf_hooks';
import { assertFixtureExited } from './acp-local-ui.mjs';

const wait = async (ms, signal) => {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    signal.throwIfAborted();
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, end - performance.now())));
  }
};
export function compareResourceWindow(before, after, elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) throw new Error('IDLE_INVALID_RESOURCE_WINDOW');
  if (before.status !== 'available' || after.status !== 'available') return { status: 'unavailable', beforeStatus: before.status, afterStatus: after.status };
  if (
    [...before.processes, ...after.processes].some(
      (row) => typeof row.startTime !== 'string' || ![row.cpuSeconds, row.rssBytes].every((value) => Number.isFinite(value) && value >= 0),
    )
  )
    return { status: 'unavailable', reason: 'resource identity or units unavailable' };
  const old = new Map(before.processes.map((row) => [`${row.pid}:${row.startTime}`, row]));
  const matched = after.processes.filter((row) => old.has(`${row.pid}:${row.startTime}`));
  if (matched.some((row) => row.cpuSeconds < old.get(`${row.pid}:${row.startTime}`).cpuSeconds)) throw new Error('IDLE_CPU_COUNTER_REGRESSED');
  const cpuSeconds = matched.reduce((sum, row) => sum + Math.max(0, row.cpuSeconds - old.get(`${row.pid}:${row.startTime}`).cpuSeconds), 0);
  return {
    status: 'observed',
    elapsedMs,
    cpuSecondsLowerBound: cpuSeconds,
    meanCpuOneCorePercent: (cpuSeconds / (elapsedMs / 1000)) * 100,
    matchedProcesses: matched.length,
    processesBefore: before.processes.length,
    processesAfter: after.processes.length,
    allIdentitiesStable: matched.length === before.processes.length && matched.length === after.processes.length,
    endSummedRssBytes: after.processes.reduce((sum, row) => sum + row.rssBytes, 0),
    endSummedPhysicalFootprintBytes:
      after.physicalFootprint?.status === 'available' ? after.processes.reduce((sum, row) => sum + row.physicalFootprintBytes, 0) : null,
    caveat:
      'Diagnostic configuration only. CPU100percent=one logical core. Polling misses exited processes and intermediate peaks; sums are not exclusive physical RAM.',
  };
}
export function normalizeIdleObservation(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('IDLE_INVALID_OBSERVATION_OPTION');
  const value = { visibleMs: 30000, hiddenMs: 15000, restoreMs: 0, ...input };
  if (Object.keys(input).some((key) => !['visibleMs', 'hiddenMs', 'restoreMs'].includes(key))) throw new Error('IDLE_INVALID_OBSERVATION_OPTION');
  for (const key of ['visibleMs', 'hiddenMs', 'restoreMs']) {
    if (!Number.isSafeInteger(value[key]) || value[key] < (key === 'restoreMs' ? 0 : 1) || value[key] > 120000) throw new Error(`IDLE_INVALID_DURATION:${key}`);
  }
  return value;
}
export async function disconnectIdleFixture(context, fixture) {
  fixture.assertScriptComplete();
  if (!fixture.owned?.size || fixture.owned.size > 64) throw new Error('IDLE_FIXTURE_OWNERSHIP_REQUIRED');
  const identities = (snapshot) => {
    if (snapshot.status !== 'available' || snapshot.processes.length > 128) throw new Error('IDLE_FIXTURE_RESOURCE_IDENTITIES_UNAVAILABLE');
    return snapshot.processes.map(({ pid, startTime }) => ({ pid, startTime }));
  };
  const before = identities(await context.observeResources());
  await fixture.stop();
  const exited = await assertFixtureExited(context, fixture);
  const after = identities(await context.observeResources());
  const owned = [...fixture.owned].map(([pid, startTime]) => ({ pid, startTime }));
  if (after.some((row) => owned.some((value) => row.pid === value.pid && row.startTime === value.startTime))) throw new Error('IDLE_FIXTURE_PROCESS_RETAINED');
  return {
    idlePrecondition: 'completed-turns-fixture-disconnected',
    action: 'intentional-control-stop-with-owned-fallback',
    providerPoolLiveMeasurement: false,
    before,
    after,
    owned,
    exited,
    settleBeforeWindowMs: 2000,
  };
}
export function validateIdleNativeWindow(snapshot, expected) {
  if (
    !snapshot ||
    !Number.isSafeInteger(snapshot.windowId) ||
    !Number.isSafeInteger(snapshot.pid) ||
    snapshot.pid <= 0 ||
    typeof snapshot.nativeMinimized !== 'boolean' ||
    typeof snapshot.isVisible !== 'boolean' ||
    snapshot.ownership?.pid !== snapshot.pid ||
    snapshot.ownership?.scope !== 'owned-electron-main-node-inspector' ||
    typeof snapshot.ownership.startTime !== 'string' ||
    !snapshot.ownership.startTime ||
    typeof snapshot.ownership.execPath !== 'string' ||
    !snapshot.ownership.execPath.startsWith('/')
  )
    throw new Error('IDLE_NATIVE_WINDOW_OWNERSHIP_UNAVAILABLE');
  if (
    expected &&
    (snapshot.windowId !== expected.windowId ||
      snapshot.pid !== expected.pid ||
      snapshot.ownership.startTime !== expected.ownership.startTime ||
      snapshot.ownership.execPath !== expected.ownership.execPath)
  )
    throw new Error('IDLE_NATIVE_WINDOW_IDENTITY_CHANGED');
  return snapshot;
}
/** Passive CDP/OS measurement; visibility is changed only by a real native window command if supported. */
export async function verifyIdleResources(context, { visibleMs = 30000, hiddenMs = 15000, restoreMs = 0, requireStatic = true, activateLegacy = false } = {}) {
  const configured = normalizeIdleObservation({ visibleMs, hiddenMs, restoreMs });
  const { page, client, signal, mark = () => {}, observeResources } = context;
  if (typeof observeResources !== 'function') throw new Error('IDLE_RESOURCE_SAMPLER_REQUIRED');
  const counts = new Map();
  let observing = false;
  const capture = (request) => {
    if (!observing) return;
    try {
      const url = new URL(request.url());
      const key = url.pathname.includes('/trpc/') ? url.pathname.split('/trpc/')[1] : 'other';
      if (counts.size < 64 || counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
    } catch {}
  };
  page.on('request', capture);
  let cdp,
    windowId,
    nativeAttempted = false,
    nativeBefore,
    hidden = { status: 'unavailable', reason: 'native window visibility not available' },
    restored = { status: 'not-requested', configuredMs: 0 };
  const display = () =>
    page.evaluate(() => ({ visibilityState: document.visibilityState, viewport: { width: innerWidth, height: innerHeight, devicePixelRatio } }));
  const metrics = async () => {
    try {
      const result = await cdp.send('Performance.getMetrics');
      return Object.fromEntries(
        result.metrics
          .filter((row) => ['JSHeapUsedSize', 'JSHeapTotalSize', 'TaskDuration', 'ScriptDuration', 'LayoutCount', 'RecalcStyleCount'].includes(row.name))
          .map((row) => [row.name, row.value]),
      );
    } catch (error) {
      return { status: 'unavailable', reason: error.message };
    }
  };
  try {
    if (activateLegacy) {
      const backgrounds = await client.appearanceBackgroundRouter.queryAppearanceBackgrounds.query();
      const legacy = backgrounds.find((row) => row.definition?.effect === 'rb-aurora');
      if (!legacy) throw new Error('IDLE_LEGACY_BACKGROUND_REQUIRED');
      await client.appearanceBackgroundRouter.activateAppearanceBackground.mutate({ id: legacy.id });
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
    await page.evaluate(() => {
      location.hash = '#/projects';
    });
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await wait(2000, signal);
    const visibleDisplay = await display();
    const visibleNativeBefore = context.windowController ? validateIdleNativeWindow(await context.windowController.snapshot()) : undefined;
    if (visibleNativeBefore && (visibleNativeBefore.nativeMinimized || !visibleNativeBefore.isVisible))
      throw new Error('IDLE_VISIBLE_NATIVE_WINDOW_NOT_VISIBLE');
    if (visibleDisplay.visibilityState !== 'visible') throw new Error('IDLE_VISIBLE_WINDOW_NOT_VISIBLE');
    counts.clear();
    observing = true;
    const initial = await observeResources(),
      initialRenderer = await metrics(),
      start = performance.now();
    mark('idle-visible-observation-start');
    await wait(visibleMs, signal);
    const visible = compareResourceWindow(initial, await observeResources(), performance.now() - start);
    const visibleRenderer = await metrics();
    const visibleDisplayAfter = await display();
    const visibleNativeAfter = context.windowController ? validateIdleNativeWindow(await context.windowController.snapshot(), visibleNativeBefore) : undefined;
    if (visibleNativeAfter && (visibleNativeAfter.nativeMinimized || !visibleNativeAfter.isVisible)) throw new Error('IDLE_VISIBLE_NATIVE_WINDOW_NOT_VISIBLE');
    observing = false;
    const visibleRequests = Object.fromEntries(counts);
    counts.clear();
    try {
      if (context.windowController) {
        nativeAttempted = true;
        nativeBefore = validateIdleNativeWindow(await context.windowController.minimize(), visibleNativeBefore);
        if (!nativeBefore.nativeMinimized) throw new Error('native window did not minimize');
      } else {
        ({ windowId } = await cdp.send('Browser.getWindowForTarget'));
        await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
      }
    } catch (error) {
      windowId = undefined;
      nativeBefore = undefined;
      hidden = { status: 'unavailable', reason: `NATIVE_MINIMIZE_CAPABILITY:${error.message}` };
    }
    if (windowId !== undefined || nativeBefore) {
      const state = await page.evaluate(() => document.visibilityState);
      if (!nativeBefore && state !== 'hidden') hidden = { status: 'unavailable', reason: `native window minimized but document visibility=${state}` };
      else {
        const hiddenDisplayBefore = await display();
        observing = true;
        const rendererBefore = await metrics();
        const before = await observeResources(),
          start = performance.now();
        mark('idle-hidden-observation-start');
        await wait(hiddenMs, signal);
        hidden = {
          ...compareResourceWindow(before, await observeResources(), performance.now() - start),
          configuredMs: hiddenMs,
          displayBefore: hiddenDisplayBefore,
          displayAfter: await display(),
          visibilityState: state,
          visibilityEvidence: nativeBefore ? 'owned-native-minimized' : 'cdp-minimized-and-dom-hidden',
          nativeBefore,
          nativeAfter: nativeBefore ? validateIdleNativeWindow(await context.windowController.snapshot(), nativeBefore) : undefined,
          requests: Object.fromEntries(counts),
          rendererBefore,
          renderer: await metrics(),
        };
        observing = false;
        if (nativeBefore ? !hidden.nativeAfter.nativeMinimized : hidden.displayAfter.visibilityState !== 'hidden')
          hidden = { ...hidden, status: 'unavailable', reason: 'hidden visibility changed during observation' };
      }
      const nativeRestored = nativeBefore ? validateIdleNativeWindow(await context.windowController.restore(), nativeBefore) : undefined;
      if (!nativeBefore) await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await page.bringToFront();
      if (restoreMs > 0) {
        await wait(2000, signal);
        const displayBefore = await display();
        if (
          hidden.status !== 'observed' ||
          displayBefore.visibilityState !== 'visible' ||
          (nativeRestored && (nativeRestored.nativeMinimized || !nativeRestored.isVisible))
        ) {
          restored = {
            status: 'unavailable',
            configuredMs: restoreMs,
            reason: hidden.status !== 'observed' ? 'hidden window was not observed' : 'restored document is not visible',
            displayBefore,
          };
        } else {
          counts.clear();
          observing = true;
          const rendererBefore = await metrics(),
            before = await observeResources(),
            start = performance.now();
          mark('idle-restored-observation-start');
          await wait(restoreMs, signal);
          restored = {
            ...compareResourceWindow(before, await observeResources(), performance.now() - start),
            configuredMs: restoreMs,
            nativeBefore: nativeRestored,
            nativeAfter: nativeRestored ? validateIdleNativeWindow(await context.windowController.snapshot(), nativeBefore) : undefined,
            displayBefore,
            displayAfter: await display(),
            rendererBefore,
            rendererAfter: await metrics(),
            requests: Object.fromEntries(counts),
          };
          observing = false;
          if (
            restored.displayAfter.visibilityState !== 'visible' ||
            (restored.nativeAfter && (restored.nativeAfter.nativeMinimized || !restored.nativeAfter.isVisible))
          )
            restored = { ...restored, status: 'unavailable', reason: 'restored visibility changed during observation' };
        }
      }
    } else if (restoreMs > 0) restored = { status: 'unavailable', configuredMs: restoreMs, reason: 'native minimize/restore capability unavailable' };
    const decorative = await page.evaluate(() => ({
      canvases: document.querySelectorAll('[data-background-effect] canvas').length,
      animations: [...document.querySelectorAll('[data-background-effect]')].reduce((count, node) => count + node.getAnimations({ subtree: true }).length, 0),
    }));
    if (requireStatic && (decorative.canvases || decorative.animations)) throw new Error('IDLE_DECORATIVE_ANIMATION_PRESENT');
    mark('idle-resource-observation-complete');
    return {
      status:
        visible.status === 'observed' &&
        visibleDisplayAfter.visibilityState === 'visible' &&
        hidden.status === 'observed' &&
        (restoreMs === 0 || restored.status === 'observed')
          ? 'passed'
          : 'unavailable',
      configured,
      profile: 'passive-local-functional-diagnostic',
      legacyBackground: activateLegacy,
      requireStatic,
      visible: {
        ...visible,
        nativeBefore: visibleNativeBefore,
        nativeAfter: visibleNativeAfter,
        configuredMs: visibleMs,
        displayBefore: visibleDisplay,
        displayAfter: visibleDisplayAfter,
        requests: visibleRequests,
        rendererBefore: initialRenderer,
        rendererAfter: visibleRenderer,
      },
      hidden,
      restored,
      decorative,
      productionPerformanceAcceptance: false,
    };
  } finally {
    observing = false;
    page.off('request', capture);
    if (nativeAttempted) await context.windowController.restore().catch(() => {});
    if (windowId !== undefined) await cdp?.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }).catch(() => {});
    await cdp?.detach();
  }
}
