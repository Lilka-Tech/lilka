import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { verifyEditorRetention } from './editor-retention.mjs';
import { verifyGuestLifecycle } from './guest-lifecycle.mjs';
import { assertFileDatabaseOracle, sendTwoTurnsThroughUi } from './quality-smoke.mjs';

export function soakCheckpointIdentity(checkpoint) {
  if (![10, 30, 60].includes(checkpoint?.minute) || checkpoint.name !== `SC32-${checkpoint.minute}min` || checkpoint.offsetMs !== checkpoint.minute * 60000)
    throw new Error('SC32_CHECKPOINT_IDENTITY_INVALID');
  return { name: checkpoint.name, minute: checkpoint.minute, scheduledOffsetMs: checkpoint.offsetMs };
}

export function createSoakPlan(durationMinutes = 10) {
  if (![10, 30, 60].includes(durationMinutes)) throw new Error('SC32_DURATION_MUST_BE_10_30_OR_60_MINUTES');
  const cycles = Array.from({ length: durationMinutes }, (_, index) => ({
    cycle: index + 1,
    scheduledOffsetMs: index * 60000,
    turns: [1, 2].map((turn) => ({
      id: `soak-${index + 1}-${turn}`,
      prompt: `SC32_SYNTHETIC_CYCLE_${index + 1}_TURN_${turn}`,
      expected: `SC32 deterministic answer ${index + 1}.${turn}`,
    })),
  }));
  return {
    durationMinutes,
    durationMs: durationMinutes * 60000,
    cadenceMs: 60000,
    expectedRequests: durationMinutes * 2,
    checkpoints: [10, 30, 60].filter((minute) => minute <= durationMinutes).map((minute) => ({ name: `SC32-${minute}min`, minute, offsetMs: minute * 60000 })),
    cycles,
  };
}
export function assertSoakFixturePrefix(events, completedCycles) {
  if (events.some((event) => ['unexpected', 'cancelled', 'disconnected', 'error-response'].includes(event.type)))
    throw new Error('SC32_FIXTURE_PROTOCOL_OR_OUTCOME_FAILURE');
  const expected = Array.from({ length: completedCycles }, (_, cycle) => [1, 2].map((turn) => `soak-${cycle + 1}-${turn}`)).flat();
  for (const type of ['accepted', 'completed']) {
    const ids = events.filter((event) => event.type === type).map((event) => event.turnId);
    if (JSON.stringify(ids) !== JSON.stringify(expected)) throw new Error(`SC32_FIXTURE_${type.toUpperCase()}_COUNT_OR_ORDER`);
  }
  return { accepted: expected.length, completed: expected.length, unexpected: 0 };
}
/** Abort and finally share the actual close promise, including late fixture attachment. */
export function createSoakFixtureCleanup(signal) {
  let fixture,
    closing,
    requested = Boolean(signal?.aborted);
  const close = () => {
    requested = true;
    if (!fixture) return Promise.resolve();
    return (closing ??= Promise.resolve().then(() => fixture.close()));
  };
  const abort = () => {
    void close().catch(() => {});
  };
  signal?.addEventListener('abort', abort, { once: true });
  return {
    attach(value) {
      if (fixture) throw Error('SC32_FIXTURE_ALREADY_ATTACHED');
      fixture = value;
      if (requested || signal?.aborted) abort();
    },
    close,
    detach() {
      signal?.removeEventListener('abort', abort);
    },
  };
}
export function assertSoakIdleState(events, completedCycles, signal) {
  signal?.throwIfAborted();
  return assertSoakFixturePrefix(events, completedCycles);
}
export function assertSoakCompletion(plan, manifest, elapsedMs, signal) {
  signal?.throwIfAborted();
  if (
    manifest.completedCycles !== plan.cycles.length ||
    elapsedMs < plan.durationMs ||
    JSON.stringify(manifest.checkpoints.map((row) => row.name)) !== JSON.stringify(plan.checkpoints.map((row) => row.name))
  )
    throw Error('SC32_REQUIRED_DURATION_OR_COVERAGE_MISSING');
}
/** Supplemental ACP/team campaigns navigate to other projects; restore the real UI scope. */
export async function restoreSoakConversationScope(page, { projectId, conversationId }, signal) {
  signal?.throwIfAborted();
  const route = `#/projects/${projectId}/work?conversation=${conversationId}`;
  await page.evaluate((route) => {
    location.hash = route;
  }, route);
  await page.waitForFunction((expected) => location.hash === expected, route, { timeout: 20000 });
  await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('.lk-work-aux-segment[data-view="files"] button').first().waitFor({ state: 'visible', timeout: 20000 });
  signal?.throwIfAborted();
}
async function residency(page) {
  const rows = await page.evaluate(() => ({
    guests: [...document.querySelectorAll('webview')].map((node) => ({
      id: node.getWebContentsId(),
      protection: node.parentElement?.getAttribute('data-guest-protection'),
    })),
    editors: document.querySelectorAll('.monaco-editor').length,
    messageSelectionRoots: document.querySelectorAll('[data-message-selection-root]').length,
  }));
  if (rows.guests.filter((row) => row.protection === 'clean').length > 3) throw new Error('SC32_CLEAN_GUEST_RESIDENCY_EXCEEDED');
  if (rows.messageSelectionRoots > 200) throw new Error('SC32_MESSAGE_DOM_RESIDENCY_EXCEEDED');
  if (rows.editors > 1) throw new Error('SC32_EDITOR_RESIDENCY_EXCEEDED');
  return rows;
}
async function sqliteCounts(databasePath, projectId, completedCycles) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const counts = db
      .query(
        'SELECT COUNT(DISTINCT c.id) AS conversations,COUNT(m.id) AS messages FROM conversation_entity c LEFT JOIN message_entity m ON m.conversationId=c.id WHERE c.projectId=?',
      )
      .get(projectId);
    if (Number(counts.conversations) !== completedCycles || Number(counts.messages) !== completedCycles * 4)
      throw new Error(`SC32_SQLITE_COUNTS:${JSON.stringify(counts)}`);
    const active = db
      .query(
        "SELECT COUNT(*) AS n FROM conversation_generation_run_entity r JOIN conversation_entity c ON c.id=r.conversationId WHERE c.projectId=? AND r.status IN ('pending','running','waiting_input')",
      )
      .get(projectId);
    if (Number(active.n) !== 0) throw new Error('SC32_ACTIVE_RUN_AFTER_CYCLE');
    return { ...counts, activeRuns: 0 };
  } finally {
    db.close();
  }
}

/** Real packaged UI soak. Root owns app/process resource supervision and the overall deadline. */
export async function verifySoak(context, { durationMinutes = 10, onCheckpoint, onCycle } = {}) {
  const { page, client, environment, signal, mark = () => {} } = context;
  const plan = createSoakPlan(durationMinutes);
  const manifest = {
    scenario: 'SC32',
    status: 'running',
    durationMinutes,
    plan: { cadenceMs: plan.cadenceMs, expectedRequests: plan.expectedRequests, checkpointNames: plan.checkpoints.map((row) => row.name) },
    completedCycles: 0,
    checkpoints: [],
    cycles: [],
    coverage: {
      realPackagedUi: true,
      http: true,
      sqliteFileOracle: true,
      editorInputUndo: true,
      browserGuests: true,
      routeCleanup: true,
      externalModels: false,
      prototypeOverrides: false,
      acpEveryCycle: typeof onCycle === 'function',
      teamAtCheckpoints: typeof onCheckpoint === 'function',
      cpuRssMeasuredByScenario: false,
    },
    failure: null,
  };
  const manifestPath = path.join(environment.paths.artifacts, 'soak-manifest.json');
  const persist = () => writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  let fixture, start;
  const fixtureCleanup = createSoakFixtureCleanup(signal);
  try {
    await persist();
    fixture = await startModelFixture({
      scenario: {
        id: `SC32-${durationMinutes}min`,
        model: 'fixture-model',
        maxRequestBytes: 1024 * 1024,
        turns: plan.cycles.flatMap((cycle) =>
          cycle.turns.map((turn) => ({
            id: turn.id,
            expect: { model: 'fixture-model', lastUserMessage: turn.prompt, stream: true },
            chunks: [{ text: turn.expected }],
          })),
        ),
      },
    });
    fixtureCleanup.attach(fixture);
    signal?.throwIfAborted();
    const workspace = path.join(environment.paths.workspaces, `soak-${durationMinutes}min`);
    await mkdir(workspace, { recursive: true });
    const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
    const quality = { fixtureScope: { workspace, projectId: seeded.projectId } };
    manifest.fixtureScope = { projectId: seeded.projectId, workspace };
    const databasePath = environment.env.LILKA_DATABASE_PATH;
    if (!databasePath) throw new Error('SC32_SQLITE_FILE_PATH_REQUIRED');
    let currentConversationId = seeded.http.conversationId;
    start = performance.now();
    const checkpoints = async () => {
      for (const checkpoint of plan.checkpoints) {
        if (manifest.checkpoints.some((row) => row.name === checkpoint.name) || performance.now() - start < checkpoint.offsetMs) continue;
        const evidence = {
          ...soakCheckpointIdentity(checkpoint),
          observedOffsetMs: performance.now() - start,
          completedCycles: manifest.completedCycles,
          fixture: assertSoakFixturePrefix(fixture.events, manifest.completedCycles),
          sqlite: await sqliteCounts(databasePath, seeded.projectId, manifest.completedCycles),
          residency: await residency(page),
        };
        if (onCheckpoint) {
          evidence.supervisor = await onCheckpoint(evidence);
          await restoreSoakConversationScope(page, { projectId: seeded.projectId, conversationId: currentConversationId }, signal);
          evidence.afterSupplementalResidency = await residency(page);
          if (evidence.afterSupplementalResidency.guests.length || evidence.afterSupplementalResidency.editors)
            throw Error('SC32_CHECKPOINT_RESOURCES_NOT_CLEANED');
        }
        manifest.checkpoints.push(evidence);
        mark(`soak-checkpoint-${checkpoint.minute}min`);
        await persist();
      }
    };
    const waitUntil = async (target) => {
      while (performance.now() - start < target) {
        assertSoakIdleState(fixture.events, manifest.completedCycles, signal);
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000, target - (performance.now() - start))));
        assertSoakIdleState(fixture.events, manifest.completedCycles, signal);
        await checkpoints();
      }
    };
    for (const cycle of plan.cycles) {
      signal?.throwIfAborted();
      await waitUntil(cycle.scheduledOffsetMs);
      const cycleStart = performance.now();
      const conversationId =
        cycle.cycle === 1
          ? seeded.http.conversationId
          : (
              await client.conversationRouter.createConversation.mutate({
                title: `SC32 cycle ${cycle.cycle}`,
                kind: 'agent',
                surface: 'chat',
                targetId: seeded.http.agentId,
                projectId: seeded.projectId,
              })
            ).id;
      currentConversationId = conversationId;
      const turns = await sendTwoTurnsThroughUi({ page, client, projectId: seeded.projectId, conversationId, turns: cycle.turns, signal, mark });
      const conversation = await assertFileDatabaseOracle(databasePath, [{ conversationId, turns: cycle.turns }]);
      const afterConversation = await residency(page);
      const supplemental = onCycle ? await onCycle({ cycle: cycle.cycle, modelFixture: fixture }) : null;
      await restoreSoakConversationScope(page, { projectId: seeded.projectId, conversationId }, signal);
      const editor = await verifyEditorRetention({ ...context, quality });
      const afterEditor = await residency(page);
      // Every cycle exercises real form/guest retention and three full route teardown cycles.
      const browser = await verifyGuestLifecycle({ ...context, quality }, { download: false, audio: false });
      const afterCleanup = await residency(page);
      if (afterCleanup.guests.length || afterCleanup.editors) throw new Error('SC32_ROUTE_RESOURCES_NOT_CLEANED');
      // Re-read SQLite after editor/browser actions: no prompt, turn or run may appear from incidental UI work.
      await assertFileDatabaseOracle(databasePath, [{ conversationId, turns: cycle.turns }]);
      const counts = await sqliteCounts(databasePath, seeded.projectId, cycle.cycle);
      const fixtureCounts = assertSoakFixturePrefix(fixture.events, cycle.cycle);
      manifest.completedCycles = cycle.cycle;
      manifest.cycles.push({
        cycle: cycle.cycle,
        conversationId,
        startedOffsetMs: cycleStart - start,
        elapsedMs: performance.now() - cycleStart,
        turns,
        conversation,
        supplemental,
        sqlite: counts,
        fixture: fixtureCounts,
        residency: { afterConversation, afterEditor, afterCleanup },
        editor: { status: editor.status, undoPreserved: editor.undoPreserved, diskUnchanged: editor.diskUnchanged },
        browser: {
          status: browser.status,
          cleanResidentCap: browser.cleanResidentCap,
          dirtyGuestRetained: browser.dirtyGuestRetained,
          cleanup: browser.cleanup,
        },
      });
      mark(`soak-cycle-${cycle.cycle}-durable-clean`);
      await persist();
      await checkpoints();
    }
    await waitUntil(plan.durationMs);
    await checkpoints();
    fixture.assertComplete();
    assertSoakFixturePrefix(fixture.events, plan.cycles.length);
    assertSoakCompletion(plan, manifest, performance.now() - start, signal);
    manifest.elapsedMs = performance.now() - start;
    manifest.status = 'passed';
    await persist();
    return manifest;
  } catch (error) {
    manifest.status = 'failed';
    manifest.failure = { name: error.name, message: error.message, completedCycles: manifest.completedCycles };
    if (start) manifest.elapsedMs = performance.now() - start;
    await persist();
    throw error;
  } finally {
    fixtureCleanup.detach();
    try {
      await fixtureCleanup.close();
      if (fixture) await writeFile(path.join(environment.paths.artifacts, 'soak-fixture-events.json'), JSON.stringify(fixture.events, null, 2));
    } catch (error) {
      manifest.status = 'failed';
      manifest.failure = { name: error.name, message: `SC32_CLEANUP:${error.message}`, completedCycles: manifest.completedCycles };
      await persist();
      throw error;
    }
  }
}
