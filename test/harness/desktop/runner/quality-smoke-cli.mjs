import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { seedTeamQualitySmoke } from '../fixtures/datasets/team-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { listenNamedFixture } from '../fixtures/network/listen.mjs';
import { verifyCancelRestart } from '../scenarios/cancel-restart.mjs';
import { createDialogueTeamQualitySmokeScenario } from '../scenarios/dialogue-team-quality-smoke.mjs';
import { verifyEditorRetention } from '../scenarios/editor-retention.mjs';
import { verifyGuestLifecycle } from '../scenarios/guest-lifecycle.mjs';
import { disconnectIdleFixture, normalizeIdleObservation, verifyIdleResources } from '../scenarios/idle-resources.mjs';
import { LOCAL_CAMPAIGNS, runLocalCampaign } from '../scenarios/local-campaigns.mjs';
import { createQualitySmokeScenario } from '../scenarios/quality-smoke.mjs';
import { verifyReconnect } from '../scenarios/reconnect.mjs';
import { observeRendererMemory } from '../scenarios/renderer-memory.mjs';
import { verifySoak } from '../scenarios/soak.mjs';
import { verifyStartupReopen } from '../scenarios/startup-reopen.mjs';
import { verifyStaticBackgrounds } from '../scenarios/static-backgrounds.mjs';
import { archivePhysicalBackendLog } from '../scenarios/storage-backend-log-archive.mjs';
import { createStorageErrorObserver } from '../scenarios/storage-error-observer.mjs';
import {
  createFanoutTeamQualitySmokeScenario,
  createParallelTeamQualitySmokeScenario,
  createTeamQualitySmokeScenario,
} from '../scenarios/team-quality-smoke.mjs';
import { verifyOriginalUpgrade } from '../scenarios/upgrade-original.mjs';
import { HarnessInterruptedError, runWithHarnessSignals } from './cancellation.mjs';
import { createHarnessEnvironment } from './environment.mjs';
import { boundedErrorDiagnostic } from './error-diagnostic.mjs';
import { validateFontAssets } from './font-assets.mjs';
import { runPackagedScenario } from './packaged-runner.mjs';
import { createHarnessSupervisor } from './supervisor.mjs';

export const HTTP_TURNS = [
  { prompt: 'HARNESS_HTTP_TURN_1', expected: 'HTTP fixture first answer' },
  { prompt: 'HARNESS_HTTP_TURN_2', expected: 'HTTP fixture second answer' },
];
export const ACP_TURNS = [
  { prompt: 'HARNESS_ACP_TURN_1', expected: 'ACP fixture first answer' },
  { prompt: 'HARNESS_ACP_TURN_2', expected: 'ACP fixture second answer' },
];

/** Only the pinned historical app has an explicit disposable connection probe. */
export function basicAcpFixtureScenario({ immutableReference } = {}) {
  return {
    version: 1,
    id: 'packaged-acp-two-turn',
    turnSelection: 'prompt-matched',
    mode: 'cooperative',
    watchdogMs: 60_000,
    ...(immutableReference ? { readinessProbe: { maxPrompts: 1 } } : {}),
    turns: ACP_TURNS.map((turn) => ({ expectedUserMessage: turn.prompt, steps: [{ type: 'text', text: turn.expected }] })),
  };
}

/** No cloud behavior is simulated as success. Startup cloud requests get explicit unavailable. */
async function startUnavailablePlatform() {
  const requests = [];
  const server = createServer((request, response) => {
    if (requests.length < 100) requests.push({ method: request.method, path: request.url, status: 503 });
    response.writeHead(503, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'PLATFORM_NOT_PART_OF_LOCAL_QUALITY_SCENARIO' }));
  });
  await listenNamedFixture(server);
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

export async function runQualitySmoke(options) {
  if (options?.strictLoopback) {
    const { withStrictLoopbackRun } = await import('./strict-loopback-run.mjs');
    return withStrictLoopbackRun(options, runQualitySmokeInternal);
  }
  return runQualitySmokeInternal(options);
}

async function runQualitySmokeInternal({
  appPath,
  fontAssets = [],
  buildProof,
  timeoutMs = 120_000,
  outerSeatbeltOnly = false,
  staticBackgrounds = false,
  team = false,
  parallelTeam = false,
  editorRetention = false,
  cancelRestart = false,
  guestLifecycle = false,
  reconnect = false,
  fanout = 0,
  teams = 1,
  queuedCancellation = false,
  startupProfile = null,
  soakMinutes = 0,
  idleResources = false,
  idleObservation,
  dialogue = false,
  dialogueInterruptions = false,
  workflow = false,
  router = false,
  crashMatrix = false,
  boundedReplay = false,
  storageQuota = false,
  localCampaign = null,
  immutableReference,
  upgradeBuild,
  signal,
  dependencies = {},
}) {
  await validateFontAssets(fontAssets);
  const resolvedIdleObservation = idleObservation === undefined ? undefined : normalizeIdleObservation(idleObservation);
  if (localCampaign && (!LOCAL_CAMPAIGNS.includes(localCampaign) || !outerSeatbeltOnly))
    throw new Error('Local campaign requires declared fixture and explicit --outer-seatbelt-only');
  const dedicated = [workflow, router, crashMatrix, boundedReplay, storageQuota, dialogueInterruptions, localCampaign].filter(Boolean).length;
  if (
    dedicated &&
    (dedicated !== 1 ||
      staticBackgrounds ||
      team ||
      parallelTeam ||
      editorRetention ||
      cancelRestart ||
      guestLifecycle ||
      reconnect ||
      fanout ||
      teams !== 1 ||
      queuedCancellation ||
      startupProfile ||
      soakMinutes ||
      idleResources ||
      dialogue ||
      immutableReference ||
      upgradeBuild)
  )
    throw new Error('Workflow, Router and crash matrix require separate dedicated campaigns');
  if (dialogueInterruptions && !outerSeatbeltOnly) throw new Error('Dialogue interruptions requires explicit --outer-seatbelt-only');
  if (crashMatrix && !outerSeatbeltOnly) throw new Error('Crash matrix requires explicit --outer-seatbelt-only');
  if (![0, 1, 4, 16, 40].includes(fanout) || ![1, 2].includes(teams) || (!fanout && teams !== 1)) throw new Error('Invalid fanout campaign');
  if (dialogue && (team || parallelTeam || fanout || queuedCancellation)) throw new Error('Dialogue requires a dedicated cap1 campaign');
  if (queuedCancellation && (team || parallelTeam || fanout)) throw new Error('Queued cancellation requires its dedicated provider-cap1 campaign');
  if (startupProfile && (!['small', 'representative', 'large'].includes(startupProfile) || cancelRestart))
    throw new Error('Startup restart campaign must not follow another restart scenario');
  if (
    soakMinutes &&
    (![10, 30, 60].includes(soakMinutes) ||
      timeoutMs < soakMinutes * 60000 + 60000 ||
      team ||
      parallelTeam ||
      fanout ||
      cancelRestart ||
      startupProfile ||
      queuedCancellation ||
      guestLifecycle ||
      editorRetention ||
      staticBackgrounds ||
      reconnect)
  )
    throw new Error('Soak requires a dedicated campaign with its full real-time safety deadline');
  if (upgradeBuild && (!immutableReference || startupProfile || cancelRestart || soakMinutes))
    throw new Error('Original upgrade requires explicit immutable first boot and its own restart campaign');
  let environment;
  let diskPressure;
  let diskExitProof;
  let supervisor;
  let platform;
  let modelFixture;
  let acpFixture;
  let teamFixture;
  const extraFixtures = [];
  let report;
  let primaryError;
  let firstFailureDiagnostic;
  const cleanupDiagnostics = [];
  let omittedCleanupDiagnostics = 0;
  const recordCleanup = (phase, error) => {
    if (cleanupDiagnostics.length < 16) cleanupDiagnostics.push({ phase, diagnostic: boundedErrorDiagnostic(error) });
    else omittedCleanupDiagnostics++;
  };
  const cleanupErrors = [];
  try {
    environment = await (dependencies.createEnvironment ?? createHarnessEnvironment)();
    if (localCampaign === 'storage-physical-full') {
      const { configureDiskPressure } = await import('../fixtures/disk-pressure/index.mjs');
      diskPressure = await configureDiskPressure({ environment, imageMiB: 512, signal });
    }
    signal?.throwIfAborted();
    if (router || queuedCancellation) environment.env.LILKA_EXECUTION_MAX_PROVIDER = '1';
    if (storageQuota) environment.env.LILKA_DIAGNOSTIC_MAX_BYTES = String(256 * 1024);
    if (teams === 2) environment.env.LILKA_EXECUTION_MAX_TEAM = '2';
    if (dialogue || dialogueInterruptions) for (const axis of ['DESKTOP', 'TEAM', 'PROVIDER']) environment.env[`LILKA_EXECUTION_MAX_${axis}`] = '1';
    supervisor = await (dependencies.createSupervisor ?? createHarnessSupervisor)({ environment, fontAssets });
    signal?.throwIfAborted();
    platform = await (dependencies.startPlatform ?? startUnavailablePlatform)();
    signal?.throwIfAborted();
    const basicScenario = createQualitySmokeScenario({
      seed: seedQualitySmoke,
      historyOracleMode: immutableReference ? 'legacy' : 'paged',
      httpTurns: HTTP_TURNS,
      acpTurns: ACP_TURNS,
      createFixtures: async () => {
        signal?.throwIfAborted();
        modelFixture = await startModelFixture({
          scenario: {
            id: 'packaged-http-two-turn',
            model: 'fixture-model',
            turns: HTTP_TURNS.map((turn, index) => ({
              id: `http-${index + 1}`,
              expect: { model: 'fixture-model', lastUserMessage: turn.prompt, stream: true },
              chunks: [{ text: turn.expected }],
            })),
          },
        });
        signal?.throwIfAborted();
        const directory = path.join(environment.root, 'acp-fixture');
        await mkdir(directory);
        acpFixture = await createAcpFixtureEndpoint({
          directory,
          onProcess: ({ pid }) => supervisor.register(pid, 'acp-fixture'),
          scenario: basicAcpFixtureScenario({ immutableReference }),
        });
        return { modelFixture, acpFixture };
      },
    });
    const scenario = async (context) => {
      const quality = await basicScenario(context);
      const registerFixture = (fixture) => extraFixtures.push(fixture);
      if (localCampaign) {
        quality.localCampaign = await runLocalCampaign(diskPressure ? { ...context, diskPressure } : context, registerFixture, {
          storageErrorObserver: diskPressure ? createStorageErrorObserver({ environment }) : undefined,
          campaign: localCampaign,
          modelFixture,
          qualityFixtureScope: quality.fixtureScope,
          spawnOwned: (...args) => supervisor.spawn(...args),
          rendererCDP: () => context.page.context().newCDPSession(context.page),
        });
        quality.coverage.localCampaign = localCampaign;
      }
      if (workflow || router) {
        const { verifyWorkflowQuality, verifyRouterQuality } = await import('../scenarios/workflow-router-quality.mjs');
        if (workflow) {
          quality.workflow = await verifyWorkflowQuality(context, registerFixture);
          quality.coverage.workflow = true;
        }
        if (router) {
          quality.router = await verifyRouterQuality(context, registerFixture, { providerCap: 1 });
          quality.coverage.router = true;
        }
      }
      if (dialogueInterruptions) {
        const { verifyDialogueInterruptions } = await import('../scenarios/dialogue-interruptions.mjs');
        quality.dialogueInterruptions = await verifyDialogueInterruptions(context, registerFixture);
        quality.coverage.dialogueInterruptions = true;
      }
      if (storageQuota) {
        const { verifyStorageQuota } = await import('../scenarios/storage-quota.mjs');
        quality.storageQuota = await verifyStorageQuota(context, registerFixture);
        quality.coverage.storageQuota = true;
      }
      if (boundedReplay) {
        const { verifyBoundedReplay } = await import('../scenarios/bounded-replay.mjs');
        quality.boundedReplay = await verifyBoundedReplay(context, registerFixture);
        quality.coverage.boundedReplay = true;
      }
      if (crashMatrix) {
        const { verifyCrashMatrix } = await import('../scenarios/crash-matrix.mjs');
        quality.crashMatrix = await verifyCrashMatrix(context, registerFixture);
        quality.coverage.crashMatrix = true;
      }
      if (editorRetention) {
        quality.editorRetention = await verifyEditorRetention({ ...context, quality });
        quality.coverage.editorRetention = true;
      }
      if (staticBackgrounds) {
        quality.staticBackgrounds = await verifyStaticBackgrounds(context);
        quality.coverage.staticBackgrounds = true;
      }
      if (guestLifecycle) {
        quality.guestLifecycle = await verifyGuestLifecycle({ ...context, quality });
        quality.coverage.guestLifecycle = true;
      }
      if (team || parallelTeam) {
        const scenario = (parallelTeam ? createParallelTeamQualitySmokeScenario : createTeamQualitySmokeScenario)({
          seed: seedTeamQualitySmoke,
          createFixtures: async ({ scenario }) => {
            teamFixture = await startModelFixture({ scenario });
            return { modelFixture: teamFixture };
          },
        });
        quality.team = await scenario(context);
        quality.coverage.teams = true;
        quality.coverage.tools = true;
        quality.coverage.toolNames = ['execute_tool/spawn_subagent_team', 'execute_tool/spawn_subagent'];
      }
      if (dialogue) {
        const campaign = createDialogueTeamQualitySmokeScenario({
          seed: seedTeamQualitySmoke,
          createFixtures: async ({ scenario }) => {
            teamFixture = await startModelFixture({ scenario });
            return { modelFixture: teamFixture };
          },
        });
        quality.dialogue = await campaign(context);
        quality.coverage.dialogue = true;
      }
      if (fanout) {
        const campaign = createFanoutTeamQualitySmokeScenario({
          seed: seedTeamQualitySmoke,
          fanout,
          teams,
          createFixtures: async ({ scenario }) => {
            teamFixture = await startModelFixture({ scenario });
            return { modelFixture: teamFixture };
          },
        });
        quality.fanout = await campaign(context);
        quality.coverage.teams = true;
        quality.coverage.fanout = fanout;
        quality.coverage.tools = true;
      }
      if (queuedCancellation) {
        const { verifyQueuedCancellation } = await import('../scenarios/queued-cancellation.mjs');
        quality.queuedCancellation = await verifyQueuedCancellation(context, (fixture) => extraFixtures.push(fixture));
        quality.coverage.queuedCancellation = true;
      }
      if (soakMinutes) {
        const { verifySoakAcpCycle } = await import('../scenarios/soak-acp.mjs');
        const { verifySoakTeamCheckpoint } = await import('../scenarios/soak-team.mjs');
        const { observeGenerationResources } = await import('../scenarios/resource-diagnostics.mjs');
        quality.soak = await verifySoak(context, {
          durationMinutes: soakMinutes,
          onCheckpoint: async ({ minute }) => ({
            team: await verifySoakTeamCheckpoint(context, { minute, registerFixture }),
            resources: { ...(await observeGenerationResources(context)), rendererMemory: await observeRendererMemory(context.page) },
          }),
          onCycle: async ({ cycle, modelFixture }) => ({
            acp: await verifySoakAcpCycle(context, {
              cycle,
              modelFixture,
              onProcess: ({ pid }) => supervisor.register(pid, 'soak-acp-fixture'),
              registerFixture,
            }),
            resources: { ...(await observeGenerationResources(context)), rendererMemory: await observeRendererMemory(context.page) },
          }),
        });
        quality.coverage.soakMinutes = soakMinutes;
      }
      if (reconnect) {
        quality.reconnect = await verifyReconnect(context, (fixture) => extraFixtures.push(fixture));
        quality.coverage.reconnect = true;
      }
      if (cancelRestart) {
        quality.cancelRestart = await verifyCancelRestart(context, (fixture) => extraFixtures.push(fixture));
        quality.coverage.cancelRestart = true;
      }
      if (idleResources) {
        const idlePrecondition = await disconnectIdleFixture(context, acpFixture);
        quality.idleResources = {
          ...(await verifyIdleResources(context, { ...resolvedIdleObservation, activateLegacy: true, requireStatic: !immutableReference })),
          idlePrecondition,
        };
        quality.coverage.idleResources = true;
      }
      if (startupProfile) {
        quality.startupReopen = await verifyStartupReopen(context, { profile: startupProfile });
        quality.coverage.startupReopen = true;
      }
      if (upgradeBuild) {
        quality.originalUpgrade = await verifyOriginalUpgrade(context, { upgradeBuild });
        quality.coverage.originalUpgrade = true;
      }
      return quality;
    };
    report = await runPackagedScenario({
      environment,
      supervisor,
      appPath,
      buildProof,
      platformOrigin: platform.origin,
      scenario,
      timeoutMs,
      nativeWindowControl: idleResources,
      outerSeatbeltOnly,
      loopbackAllocator: dependencies.loopbackAllocator,
      immutableReference,
      signal,
    });
  } catch (error) {
    primaryError = error;
    firstFailureDiagnostic = boundedErrorDiagnostic(error);
  } finally {
    for (const fixture of [modelFixture, acpFixture, teamFixture, ...extraFixtures]) {
      try {
        await (fixture?.close?.() ?? fixture?.stop?.());
      } catch (error) {
        recordCleanup('fixture', error);
        cleanupErrors.push(error.message);
      }
    }
    try {
      if (supervisor) {
        const stopped = await supervisor.close();
        if (stopped?.status === 'exit-confirmed' && stopped.remaining === 0) diskExitProof = { runId: environment.runId, remainingOwned: 0 };
      } else if (environment) diskExitProof = { runId: environment.runId, remainingOwned: 0, prelaunchNoSupervisor: true };
    } catch (error) {
      recordCleanup('supervisor', error);
      cleanupErrors.push(error.message);
    }
    try {
      await platform?.close();
    } catch (error) {
      recordCleanup('platform', error);
      cleanupErrors.push(error.message);
    }
    if (diskPressure) {
      try {
        if (!diskExitProof) throw new Error('DISK_PRESSURE_OWNED_EXIT_NOT_CONFIRMED');
        await diskPressure.close({ exitConfirmedProof: diskExitProof });
      } catch (error) {
        recordCleanup('disk', error);
        cleanupErrors.push(`Disk pressure cleanup failed: ${error.message}`);
      }
    }
    if (environment && localCampaign === 'storage-physical-full') {
      try {
        await archivePhysicalBackendLog({ environment, exitConfirmedProof: diskExitProof });
      } catch (error) {
        recordCleanup('log-archive', error);
        cleanupErrors.push(`Physical backend log archival failed: ${error.message}`);
      }
    }
    if (environment) {
      try {
        await environment.cleanup({ preserveArtifacts: true });
      } catch (error) {
        recordCleanup('environment', error);
        cleanupErrors.push(`Environment cleanup failed: ${error.message}`);
      }
      try {
        await writeFile(
          path.join(environment.paths.artifacts, 'fixture-records.json'),
          JSON.stringify(
            {
              platform: { behavior: 'explicit-unavailable-not-default-success', requests: platform?.requests ?? [] },
              firstFailureDiagnostic,
              cleanupDiagnostics,
              omittedCleanupDiagnostics,
              setupError: primaryError ? { name: primaryError.name, message: primaryError.message } : null,
              http: modelFixture?.events ?? [],
              team: teamFixture?.events ?? [],
              cancelRestart: extraFixtures.map((fixture) => fixture.events),
              acp: acpFixture?.events ?? [],
              acpAcceptedSequence: acpFixture?.acceptedSequence ?? [],
              acpOracleErrors: acpFixture?.oracleErrors ?? [],
              cleanupErrors,
            },
            null,
            2,
          ),
        );
      } catch (error) {
        recordCleanup('evidence', error);
        cleanupErrors.push(`Evidence write failed: ${error.message}`);
      }
    }
  }
  if (cleanupErrors.length)
    throw new AggregateError(
      [...(primaryError ? [primaryError] : []), ...cleanupErrors.map((message) => new Error(message))],
      'Harness or fixture cleanup failed',
    );
  if (primaryError) throw primaryError;
  return { ...report, artifacts: environment.paths.artifacts };
}

export function parseQualitySmokeArguments(args) {
  const [appPath, receiptPath, ...modes] = args;
  if (
    modes.some(
      (mode) =>
        ![
          '--outer-seatbelt-only',
          '--strict-loopback',
          '--static-backgrounds',
          '--team',
          '--parallel-team',
          '--editor-retention',
          '--cancel-restart',
          '--guest-lifecycle',
          '--reconnect',
          '--two-teams',
          '--queued-cancel',
          '--startup-small',
          '--startup-representative',
          '--startup-large',
          '--fanout=1',
          '--fanout=4',
          '--fanout=16',
          '--fanout=40',
          '--soak=10',
          '--soak=30',
          '--soak=60',
          '--idle-resources',
          '--dialogue',
          '--dialogue-interruptions',
          '--workflow',
          '--router',
          '--crash-matrix',
          '--bounded-replay',
          '--storage-quota',
        ].includes(mode) &&
        !mode.startsWith('--font-asset=') &&
        !mode.startsWith('--immutable-reference=') &&
        !mode.startsWith('--upgrade-build=') &&
        !(mode.startsWith('--local-campaign=') && LOCAL_CAMPAIGNS.includes(mode.slice('--local-campaign='.length))),
    )
  )
    throw new Error('Unknown mode; no automatic sandbox fallback is allowed');
  if (!appPath || !receiptPath || appPath.startsWith('--') || receiptPath.startsWith('--'))
    throw new Error('Usage: bun test/harness/desktop/runner/quality-smoke-cli.mjs <packaged-app-path> <build-receipt.json>');
  if (
    new Set(modes).size !== modes.length ||
    ['--fanout=', '--soak=', '--immutable-reference=', '--upgrade-build=', '--local-campaign='].some(
      (prefix) => modes.filter((mode) => mode.startsWith(prefix)).length > 1,
    ) ||
    ['--startup-small', '--startup-representative', '--startup-large'].filter((mode) => modes.includes(mode)).length > 1 ||
    (modes.includes('--team') && modes.includes('--parallel-team'))
  )
    throw new Error('Duplicate or ambiguous campaign modes');
  if (['--immutable-reference=', '--upgrade-build='].some((prefix) => modes.includes(prefix))) throw new Error('Empty campaign file path');
  const fonts = modes.filter((mode) => mode.startsWith('--font-asset='));
  if (fonts.length > 4 || fonts.some((mode) => !path.isAbsolute(mode.slice('--font-asset='.length)))) throw Error('FONT_ASSET_PATH_INVALID_MAX4');
  const dedicated = modes.filter(
    (mode) =>
      ['--workflow', '--router', '--crash-matrix', '--bounded-replay', '--storage-quota', '--dialogue-interruptions'].includes(mode) ||
      mode.startsWith('--local-campaign='),
  );
  if (
    dedicated.length &&
    (dedicated.length !== 1 ||
      modes.some((mode) => mode !== dedicated[0] && mode !== '--outer-seatbelt-only' && mode !== '--strict-loopback' && !mode.startsWith('--font-asset=')))
  )
    throw new Error('Workflow, Router and crash matrix require separate dedicated campaigns');
  if (modes.some((mode) => mode.startsWith('--local-campaign=')) && !modes.includes('--outer-seatbelt-only'))
    throw new Error('Local campaign requires explicit --outer-seatbelt-only');
  if (modes.includes('--dialogue-interruptions') && !modes.includes('--outer-seatbelt-only'))
    throw new Error('Dialogue interruptions requires explicit --outer-seatbelt-only');
  if (modes.includes('--crash-matrix') && !modes.includes('--outer-seatbelt-only')) throw new Error('Crash matrix requires explicit --outer-seatbelt-only');
  if (modes.includes('--two-teams') && !modes.some((mode) => mode.startsWith('--fanout='))) throw new Error('Two teams requires fanout');
  return { appPath, receiptPath, modes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await runWithHarnessSignals(async ({ signal }) => {
      const { appPath, receiptPath, modes } = parseQualitySmokeArguments(process.argv.slice(2));
      const upgradeMode = modes.find((mode) => mode.startsWith('--upgrade-build='));
      const upgradeBuild = upgradeMode ? JSON.parse(await readFile(upgradeMode.slice('--upgrade-build='.length), 'utf8')) : undefined;
      const referenceMode = modes.find((mode) => mode.startsWith('--immutable-reference='));
      const immutableReference = referenceMode ? JSON.parse(await readFile(referenceMode.slice('--immutable-reference='.length), 'utf8')) : undefined;
      if (
        immutableReference &&
        (modes.some((mode) =>
          [
            '--team',
            '--parallel-team',
            '--cancel-restart',
            '--guest-lifecycle',
            '--reconnect',
            '--two-teams',
            '--queued-cancel',
            '--startup-small',
            '--startup-representative',
            '--startup-large',
            '--dialogue',
          ].includes(mode),
        ) ||
          modes.some((mode) => mode.startsWith('--soak=')))
      )
        throw new Error('Original immutable baseline supports basic+idle only in this CLI; upgrade uses a dedicated explicit scenario');
      const soakMinutes = Number(modes.find((mode) => mode.startsWith('--soak='))?.split('=')[1] ?? 0);
      const result = await runQualitySmoke({
        signal,
        appPath: path.resolve(appPath),
        fontAssets: modes.filter((mode) => mode.startsWith('--font-asset=')).map((mode) => mode.slice('--font-asset='.length)),
        buildProof: JSON.parse(await readFile(receiptPath, 'utf8')),
        outerSeatbeltOnly: modes.includes('--outer-seatbelt-only'),
        strictLoopback: modes.includes('--strict-loopback'),
        staticBackgrounds: modes.includes('--static-backgrounds'),
        team: modes.includes('--team'),
        parallelTeam: modes.includes('--parallel-team'),
        editorRetention: modes.includes('--editor-retention'),
        cancelRestart: modes.includes('--cancel-restart'),
        guestLifecycle: modes.includes('--guest-lifecycle'),
        reconnect: modes.includes('--reconnect'),
        fanout: Number(modes.find((mode) => mode.startsWith('--fanout='))?.split('=')[1] ?? 0),
        teams: modes.includes('--two-teams') ? 2 : 1,
        queuedCancellation: modes.includes('--queued-cancel'),
        startupProfile: modes.includes('--startup-large')
          ? 'large'
          : modes.includes('--startup-representative')
            ? 'representative'
            : modes.includes('--startup-small')
              ? 'small'
              : null,
        soakMinutes,
        immutableReference,
        upgradeBuild,
        idleResources: modes.includes('--idle-resources'),
        dialogue: modes.includes('--dialogue'),
        dialogueInterruptions: modes.includes('--dialogue-interruptions'),
        workflow: modes.includes('--workflow'),
        router: modes.includes('--router'),
        crashMatrix: modes.includes('--crash-matrix'),
        boundedReplay: modes.includes('--bounded-replay'),
        storageQuota: modes.includes('--storage-quota'),
        localCampaign: modes.find((mode) => mode.startsWith('--local-campaign='))?.slice('--local-campaign='.length) ?? null,
        timeoutMs: soakMinutes
          ? soakMinutes * 60000 + 120000
          : modes.includes('--startup-large')
            ? 600000
            : modes.some((mode) => mode.startsWith('--local-campaign='))
              ? 600000
              : modes.includes('--crash-matrix')
                ? 600000
                : modes.includes('--bounded-replay')
                  ? 180000
                  : 120000,
      });
      console.log(JSON.stringify(result, null, 2));
      if (result.status !== 'quality-passed-performance-inconclusive') process.exitCode = 1;
    });
  } catch (error) {
    if (!(error instanceof HarnessInterruptedError)) throw error;
    process.exitCode = error.signal === 'SIGINT' ? 130 : 143;
  }
}
