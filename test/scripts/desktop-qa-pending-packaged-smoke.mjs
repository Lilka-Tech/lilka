/** QA of the current packaged desktop with a disposable profile. No personal credentials. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createTRPCClient, httpLink } from '@trpc/client';

const root = process.cwd();
const out = path.join(root, `output/playwright/desktop-qa-pending/${process.env.LILKA_QA_CLOUD_SESSION ? 'cloud' : 'desktop'}`);
await mkdir(out, { recursive: true });
const temp = await mkdtemp(path.join(tmpdir(), 'lilka-pending-packaged-'));
const data = path.join(temp, 'data');
const workspace = path.join(temp, 'workspace');
await mkdir(workspace);
await writeFile(path.join(workspace, 'existing.txt'), 'original');
const port = await new Promise((resolve) => {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    const value = server.address().port;
    server.close(() => resolve(value));
  });
});
const executable = path.join(root, 'dist-electron-out/mac-arm64/Lilka.app/Contents/MacOS/Lilka');
const session = process.env.LILKA_QA_CLOUD_SESSION ? JSON.parse(await readFile(process.env.LILKA_QA_CLOUD_SESSION, 'utf8')) : null;
const child = spawn(executable, [], {
  detached: true,
  stdio: 'ignore',
  env: {
    ...process.env,
    LILKA_DATA_DIR: data,
    LILKA_PERFORMANCE_SMOKE_CDP_PORT: String(port),
    ...(session
      ? {
          LILKA_PLATFORM_API_URL: session.apiOrigin ?? session.origin ?? 'http://127.0.0.1:59401',
        }
      : {}),
  },
});
let browser;
let page;
let cleanupCloud;
let sidecarClient;
let frontendSessionReady = false;
const remoteRequestDiagnostics = [];
const result = { isolatedProfile: true, desktop: {}, cloud: null };
try {
  const deadline = Date.now() + 90000;
  while (!browser && Date.now() < deadline) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  assert(browser, 'packaged Electron did not start');
  while (!page && Date.now() < deadline) {
    page = browser.contexts()[0]?.pages()[0];
    if (!page) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert(page, 'packaged renderer did not start');
  const networkDiagnostics = await page.context().newCDPSession(page);
  await networkDiagnostics.send('Network.enable');
  await networkDiagnostics.send('Audits.enable');
  networkDiagnostics.on('Audits.issueAdded', ({ issue }) =>
    remoteRequestDiagnostics.push({ operation: 'auditIssue', code: issue.code, corsError: issue.details?.corsIssueDetails?.corsErrorStatus }),
  );
  networkDiagnostics.on('Network.loadingFailed', (event) =>
    remoteRequestDiagnostics.push({
      operation: 'cdpLoadingFailed',
      error: event.errorText,
      blockedReason: event.blockedReason,
      corsErrorStatus: event.corsErrorStatus,
      type: event.type,
      canceled: event.canceled,
    }),
  );
  page.on('console', (message) => {
    if (message.type() === 'error')
      remoteRequestDiagnostics.push({ operation: 'consoleError', text: message.text().replace(/Bearer\s+\S+/g, 'Bearer [redacted]') });
  });
  page.on('requestfailed', (request) => {
    const address = new URL(request.url());
    remoteRequestDiagnostics.push({ operation: 'requestfailed', origin: address.origin, path: address.pathname, error: request.failure()?.errorText });
  });
  page.on('response', async (response) => {
    const address = new URL(response.url());
    if (address.pathname.includes('remoteSessionRouter.syncSession')) {
      const payload = await response.json().catch(() => null);
      const entries = Array.isArray(payload) ? payload : [payload];
      for (const entry of entries)
        remoteRequestDiagnostics.push({
          operation: 'syncSession',
          status: response.status(),
          ready: entry?.result?.data?.ready,
          error: entry?.error?.message,
          code: entry?.error?.data?.code,
        });
      if (entries.some((entry) => entry?.result?.data?.ready === true || entry?.result?.data?.json?.ready === true)) frontendSessionReady = true;
    }
    if (address.pathname.includes('userRouter.getMyProfile'))
      remoteRequestDiagnostics.push({ origin: address.origin, path: address.pathname, status: response.status() });
  });
  await page.waitForFunction(() => Boolean(window.electronAPI?.localServerUrl));
  const endpoint = await page.evaluate(() => window.electronAPI.localServerUrl);
  const client = createTRPCClient({
    links: [httpLink({ url: `${endpoint}/trpc` })],
  });
  sidecarClient = client;
  const probeRendererSidecar = async (stage) => {
    const probe = await page.evaluate(async (endpoint) => {
      try {
        const response = await fetch(`${endpoint}/trpc/userSettingsRouter.queryUserSettings`);
        return { ok: response.ok, status: response.status };
      } catch (error) {
        return { ok: false, error: String(error) };
      }
    }, endpoint);
    remoteRequestDiagnostics.push({ operation: 'rendererSidecarProbe', stage, ...probe });
  };
  await probeRendererSidecar('before-route');
  await page.evaluate(() => {
    window.qaFetchFailures = [];
    const nativeFetch = window.fetch;
    window.fetch = async function (input, options) {
      try {
        return await nativeFetch.call(this, input, options);
      } catch (error) {
        const address = new URL(typeof input === 'string' ? input : input.url);
        window.qaFetchFailures.push({
          path: address.pathname,
          method: options?.method ?? 'GET',
          signalAborted: options?.signal?.aborted,
          errorName: error.name,
          errorMessage: error.message,
        });
        throw error;
      }
    };
  });
  if (process.env.LILKA_QA_NETWORK_ONLY === '1') {
    const probeCases = async () =>
      page.evaluate(async (endpoint) => {
        const output = [];
        for (const [name, options] of [
          ['simple-get', {}],
          ['json-get', { headers: { 'content-type': 'application/json' } }],
          ['json-post', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }],
        ]) {
          try {
            const response = await fetch(`${endpoint}/trpc/${name === 'json-post' ? 'qa.nonexistent' : 'userSettingsRouter.queryUserSettings'}`, options);
            output.push({ name, status: response.status });
          } catch (error) {
            output.push({ name, error: String(error) });
          }
        }
        return output;
      }, endpoint);
    const stages = [{ stage: 'before-route', cases: await probeCases() }];
    const diagnosticRoute = async (route) => route.continue();
    await page.route('https://api.lilka.tech/**', diagnosticRoute);
    stages.push({ stage: 'after-narrow-route', cases: await probeCases() });
    await page.unroute('https://api.lilka.tech/**', diagnosticRoute);
    stages.push({ stage: 'after-unroute', cases: await probeCases() });
    await page.reload({ waitUntil: 'domcontentloaded' });
    stages.push({ stage: 'after-reload-no-route', cases: await probeCases() });
    const preflight = await fetch(`${endpoint}/trpc/qa.nonexistent`, {
      method: 'OPTIONS',
      headers: { Origin: 'null', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    await writeFile(
      path.join(out, 'network-diagnostic.json'),
      JSON.stringify(
        {
          stages,
          preflight: {
            status: preflight.status,
            allowOrigin: preflight.headers.get('access-control-allow-origin'),
            allowHeaders: preflight.headers.get('access-control-allow-headers'),
            allowMethods: preflight.headers.get('access-control-allow-methods'),
          },
          remoteRequestDiagnostics,
        },
        null,
        2,
      ),
    );
    throw new Error('QA_NETWORK_ONLY_COMPLETE');
  }
  if (session) {
    const origin = session.apiOrigin ?? session.origin ?? 'http://127.0.0.1:59401';
    assert.equal(await page.evaluate(() => window.electronAPI.platformApiOrigin), origin);
    // Renderer and sidecar use the same trusted configuration. Do not intercept
    // traffic: the API verifies the synthetic JWT through its normal guards.
    await probeRendererSidecar('shared-platform-origin-before-reload');
    const payload = JSON.parse(Buffer.from(session.accessToken.split('.')[1], 'base64url').toString());
    await page.evaluate(
      ({ accessToken, tenantId, sub }) => {
        localStorage.removeItem('lilka:mock-user');
        localStorage.setItem('lilka:active-tenant-id', tenantId);
        localStorage.setItem(
          'lilka:api-auth-session',
          JSON.stringify({
            accessToken,
            refreshToken: 'synthetic-unused-refresh',
            accessTokenExpiresAt: Date.now() + 3600000,
            refreshTokenExpiresAt: Date.now() + 3600000,
            user: {
              sub,
              name: 'QA desktop cloud',
              email: 'qa-desktop@example.invalid',
              picture: null,
            },
          }),
        );
      },
      {
        accessToken: session.accessToken,
        tenantId: session.tenantId,
        sub: payload.sub,
      },
    );
  }
  if (session && process.env.LILKA_QA_NO_RELOAD === '1') {
    // Exercise the application's existing cross-window account synchronization;
    // do not invoke desktop session sync or change auth guards from this fixture.
    await page.evaluate(() =>
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'lilka:api-auth-session', newValue: localStorage.getItem('lilka:api-auth-session'), storageArea: localStorage }),
      ),
    );
    await probeRendererSidecar('storage-event-without-reload');
  } else {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    await probeRendererSidecar('after-reload');
  }
  if (session) {
    const deadline = Date.now() + 30000;
    while (!frontendSessionReady && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
    assert(frontendSessionReady, `Frontend did not synchronize its remote session: ${JSON.stringify(remoteRequestDiagnostics)}`);
    assert.equal((await client.userSettingsRouter.queryUserSettings.query()).activeAccountId, session.userId);
  } else {
    const settings = await client.userSettingsRouter.queryUserSettings.query();
    assert.equal(settings.activeAccountId, null);
    await page.evaluate(() => {
      location.hash = '#/login';
    });
    await page.getByRole('button', { name: 'Use without an account', exact: true }).click();
    await page.waitForFunction(() => !location.hash.startsWith('#/login'));
    assert.deepEqual(await page.evaluate(() => ({ mock: localStorage.getItem('lilka:mock-user'), session: localStorage.getItem('lilka:api-auth-session') })), {
      mock: null,
      session: null,
    });
    result.desktop.withoutLogin = true;
  }
  const project = await client.projectRouter.createProject.mutate({
    name: 'QA pending desktop',
    localFolderPath: workspace,
    useRtk: false,
  });
  if (!session) {
    const settings = await client.userSettingsRouter.queryUserSettings.query();
    assert.equal(project.ownerId, settings.id);
    await page.waitForFunction(() => !location.hash.startsWith('#/login'));
  }
  const ipc = await page.evaluate(() => window.electronAPI.getSystemPermissions());
  const toolStatus = await client.appPermissionRouter.systemPermissions.query();
  assert.deepEqual(toolStatus.capabilities, ipc.capabilities);
  assert.equal(toolStatus.source, 'electron');
  result.desktop.permissionAgreement = true;
  result.desktop.permissionSnapshot = ipc;
  const health = await fetch(`${endpoint}/api/audio-prompts/health`).then((response) => {
    assert.equal(response.status, 200);
    return response.json();
  });
  assert.equal(typeof health.ffmpeg, 'boolean');
  assert.equal(typeof health.whisper, 'boolean');
  // Synthetic PCM silence; upload/playback transport only, no microphone or inference.
  const wav = Buffer.alloc(364);
  wav.write('RIFF');
  wav.writeUInt32LE(356, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(320, 40);
  const uploaded = await fetch(`${endpoint}/api/audio-prompts`, {
    method: 'POST',
    headers: { 'content-type': 'audio/wav' },
    body: wav,
  });
  assert.equal(uploaded.status, 201);
  const audio = await uploaded.json();
  assert.equal(audio.transcript, null);
  assert.deepEqual(Buffer.from(await (await fetch(`${endpoint}${audio.previewUrl}`)).arrayBuffer()), wav);
  result.desktop.audioTransport = {
    dynamicOrigin: true,
    bytes: wav.length,
    exactPlaybackBytes: true,
    dependencies: health,
    inference: false,
  };
  const sample = async () => {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,pcpu='], {
      encoding: 'utf8',
    })
      .trim()
      .split('\n')
      .map((line) => {
        const [pid, parentPid, rssKiB, cpuPercent] = line.trim().split(/\s+/).map(Number);
        return { pid, parentPid, rssKiB, cpuPercent };
      });
    const ids = new Set([child.pid]);
    for (let round = 0; round < 12; round++) for (const row of rows) if (ids.has(row.parentPid)) ids.add(row.pid);
    const processes = rows.filter((row) => ids.has(row.pid));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics = await cdp.send('Performance.getMetrics');
    await cdp.detach();
    return {
      timestamp: new Date().toISOString(),
      processes,
      rssKiB: processes.reduce((sum, row) => sum + row.rssKiB, 0),
      rendererHeapBytes: metrics.metrics.find((row) => row.name === 'JSHeapUsedSize')?.value ?? null,
    };
  };
  await new Promise((resolve) => setTimeout(resolve, 1000));
  result.desktop.performance = { idle: await sample(), afterCycles: [] };
  await page.evaluate((id) => {
    location.hash = `#/projects/${id}/work`;
  }, project.id);
  if (process.env.LILKA_QA_CLOUD_ONLY !== '1') {
    const files = page.getByRole('button', { name: 'Files', exact: true });
    await files.click();
    await page.getByRole('button', { name: 'Open file existing.txt', exact: true }).click();
    await page.getByRole('button', { name: 'New file', exact: true }).click();
    await page.locator('.monaco-editor').click();
    await page.keyboard.type('QA ação');
    await page.keyboard.press('Enter');
    await page.keyboard.type('日本語');
    await page.keyboard.press('Meta+s');
    let dialog = page.getByRole('dialog', {
      name: 'Save document',
      exact: true,
    });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await page.locator('.monaco-editor').click();
    await page.keyboard.press('Meta+s');
    dialog = page.getByRole('dialog', { name: 'Save document', exact: true });
    await dialog.getByRole('textbox').fill('existing.txt');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await readFile(path.join(workspace, 'existing.txt'), 'utf8'), 'original');
    await dialog.getByRole('textbox').fill('saved.txt');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await readFile(path.join(workspace, 'saved.txt'), 'utf8'), 'QA ação\n日本語');
    await page.getByText('saved.txt', { exact: true }).first().waitFor();
    await page.locator('.monaco-editor .view-lines').filter({ hasText: 'QA ação' }).first().waitFor();
    result.desktop.scratchCancelCollisionUnicodeSave = true;
    result.desktop.savedTabVisible = true;
    await page.getByRole('button', { name: 'Expand panel to full width', exact: true }).click();
    const geometry = await page.evaluate(() => {
      const header = document.querySelector('.lk-electron-titlebar__nav--primary');
      const toolbar = document.querySelector('.lk-worktree-bar-band');
      const h = header.getBoundingClientRect(),
        t = toolbar.getBoundingClientRect();
      return {
        headerBottom: h.bottom,
        toolbarTop: t.top,
        hit: document.elementFromPoint(t.left + 20, t.top + t.height / 2)?.closest('.lk-worktree-bar-band') !== null,
      };
    });
    assert(geometry.toolbarTop >= geometry.headerBottom, JSON.stringify(geometry));
    assert(geometry.hit);
    result.desktop.expandedGeometry = geometry;
    await page.screenshot({ path: path.join(out, 'expanded-files.png') });
    await new Promise((resolve) => setTimeout(resolve, 500));
    result.desktop.performance.cycleBaseline = await sample();
    for (let cycle = 1; cycle <= 3; cycle++) {
      await page
        .getByRole('button', {
          name: 'Restore panel width (up to 90% of the window)',
          exact: true,
        })
        .click();
      await page
        .getByRole('button', {
          name: 'Expand panel to full width',
          exact: true,
        })
        .click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      result.desktop.performance.afterCycles.push({
        cycle,
        ...(await sample()),
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    result.desktop.performance.recovery = await sample();
  }
  if (!session && process.env.LILKA_QA_CHECK_VOICE === '1') {
    await page.evaluate(() => {
      location.hash = '#/projects?view=settings&section=voice';
    });
    const picker = page.getByRole('combobox', { name: 'Local Whisper model', exact: true });
    await picker.selectOption('tiny');
    const until = Date.now() + 10000;
    while ((await client.userSettingsRouter.queryUserSettings.query()).transcriptionWhisperModel !== 'tiny' && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await client.userSettingsRouter.queryUserSettings.query()).transcriptionWhisperModel, 'tiny');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await picker.waitFor();
    assert.equal(await picker.inputValue(), 'tiny');
    const catalog = await (await fetch(`${endpoint}/api/audio-prompts/models`)).json();
    assert.equal(catalog.find((model) => model.model === 'tiny')?.available, true);
    await page.getByText('Installed and checksum verified', { exact: true }).waitFor();
    const aiff = path.join(temp, 'qa-speech.aiff'),
      mp3 = path.join(temp, 'qa-speech.mp3');
    execFileSync('/usr/bin/say', ['-v', 'Samantha', '-o', aiff, 'The blue notebook is on the wooden table. This is a synthetic audio test.']);
    execFileSync('ffmpeg', ['-y', '-i', aiff, '-ar', '16000', '-ac', '1', mp3], { stdio: 'ignore' });
    const response = await fetch(`${endpoint}/api/audio-prompts?transcribe=true`, {
      method: 'POST',
      headers: { 'content-type': 'audio/mpeg' },
      body: await readFile(mp3),
      signal: AbortSignal.timeout(90000),
    });
    assert.equal(response.status, 201);
    const speech = await response.json();
    assert.equal(speech.model, 'tiny');
    assert.match(speech.transcript.toLowerCase(), /blue notebook.*wooden table/);
    await page.screenshot({ path: path.join(out, 'voice-configured-packaged.png') });
    result.desktop.voice = {
      configuredByUi: true,
      persistedAfterReload: true,
      checkpointVerified: true,
      model: speech.model,
      syntheticSpeechTranscribed: true,
      implicitDownload: false,
    };
  }
  if (session) {
    await client.projectRouter.linkProjectToRemote.mutate({
      projectId: project.id,
      remoteId: session.projectId,
    });
    // Invoke the actual registered native tool definition. Its trusted transport
    // adapter forwards to the packaged sidecar RPC; no LLM selection is claimed.
    const { RemoteAdministrationTools } = await import('../../src/server/lilka/tools/outbound/tools/lilka/remote-administration.tools.ts');
    const definitions = new Map();
    new RemoteAdministrationTools(
      { register: (name, definition) => definitions.set(name, definition) },
      {
        execute: (projectId, group, input, principal) => {
          assert.equal(principal, session.userId);
          return client.remoteAdminRouter.execute.mutate({ projectId, group, input });
        },
      },
    ).registerAll();
    const cloud = (input) => definitions.get('cloud_admin').execute(input, undefined, { projectId: project.id, memoryPrincipal: session.userId });
    await assert.rejects(() => definitions.get('cloud_admin').execute({ action: 'listSecrets' }, undefined, {}));
    const deployments = await cloud({ action: 'listDeployments' });
    const template = deployments.find((row) => row.status === 'active');
    assert(template?.activeRevisionId);
    const revisions = await cloud({ action: 'listRevisions', id: template.id });
    const revision = revisions.find((row) => row.id === template.activeRevisionId);
    assert(revision?.artifactDigest);
    const logicalNames = Object.keys(revision.bindings);
    assert.equal(logicalNames.length, 1, 'fixture must declare exactly one model credential');
    const privateEnvironment = JSON.parse(await readFile(path.join(path.dirname(process.env.LILKA_QA_CLOUD_SESSION), 'env.private.json'), 'utf8'));
    const value = privateEnvironment.CLOUD_FIXTURE_MODEL_SECRET;
    assert.equal(typeof value, 'string');
    assert(value.length > 0);
    const local = await client.localSecretRouter.createUserProjectSecret.mutate({
      projectId: project.id,
      name: `QA_DESKTOP_${project.id.replaceAll('-', '_')}`.toUpperCase(),
      value,
    });
    let secret;
    let deployment;
    cleanupCloud = async () => {
      if (secret) await cloud({ action: 'revokeSecret', secretId: secret.id });
      if (deployment) await cloud({ action: 'updateDeployment', id: deployment.id, status: 'inactive' });
      await client.localSecretRouter.revokeUserProjectSecret.mutate({ projectId: project.id, secretId: local.id });
    };
    secret = await cloud({ action: 'createSecret', name: `QA_DESKTOP_${project.id.replaceAll('-', '_')}`.toUpperCase(), localSecretRef: local.id });
    assert(secret?.id);
    assert(!JSON.stringify(secret).includes(value));
    assert(!JSON.stringify(secret).includes('vaultRef'));
    deployment = await cloud({ action: 'createDeployment', name: `QA desktop ${project.id}` });
    const bound = await cloud({
      action: 'createRevision',
      id: deployment.id,
      artifactDigest: revision.artifactDigest,
      policy: revision.policy,
      bindings: { [logicalNames[0]]: secret.id },
    });
    await cloud({ action: 'activateDeployment', id: deployment.id, revisionId: bound.id });
    const deploymentId = deployment.id;
    const created = await cloud({ action: 'createRun', deploymentId, input: { instruction: 'QA desktop run' }, requestKey: `qa-desktop-${project.id}` });
    const runId = created.run?.id ?? created.id;
    assert(runId);
    let run;
    const until = Date.now() + 30000;
    do {
      run = await client.remoteAdminRouter.execute.mutate({
        projectId: project.id,
        group: 'cloud',
        input: { action: 'getRun', id: runId },
      });
      if (['succeeded', 'failed', 'cancelled'].includes(run.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 300));
    } while (Date.now() < until);
    assert.equal(run.status, 'succeeded');
    await page.evaluate((id) => {
      location.hash = `#/projects/${id}/harness/resources/triggers`;
    }, project.id);
    if (process.env.LILKA_QA_NO_RELOAD !== '1') {
      frontendSessionReady = false;
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
    const resyncDeadline = Date.now() + 30000;
    while (!frontendSessionReady && Date.now() < resyncDeadline) await new Promise((resolve) => setTimeout(resolve, 100));
    assert(frontendSessionReady, `Reload did not synchronize its remote session: ${JSON.stringify(remoteRequestDiagnostics)}`);
    await page.getByText('Cloud execution and webhooks', { exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Remote administration connected' }).waitFor({ timeout: 30000 });
    await page.getByRole('button', { name: 'Load runs', exact: true }).click();
    const runRow = page.getByText(runId, { exact: false }).first();
    await runRow.waitFor();
    await runRow.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, 'cloud-run-ui.png') });
    const secretGroup = page.getByRole('group', { name: 'Cloud worker secrets', exact: true });
    await secretGroup.getByRole('button', { name: 'Load cloud secrets', exact: true }).click();
    await secretGroup.getByRole('combobox', { name: /^Local credential/ }).selectOption(local.id);
    const secretRow = secretGroup.locator('.lk-remote-admin-run').filter({ hasText: secret.id });
    const actionResponse = (action) =>
      page.waitForResponse(
        (response) =>
          response.url().includes('remoteAdminRouter.execute') &&
          response.request().method() === 'POST' &&
          response.request().postData()?.includes(`"${action}"`) &&
          response.status() === 200,
      );
    const rotated = actionResponse('rotateSecret');
    await secretRow.getByRole('button', { name: 'Rotate from selected local credential', exact: true }).click();
    await rotated;
    assert.equal((await cloud({ action: 'listSecrets' })).find((row) => row.id === secret.id)?.version, 2);
    await secretRow.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, 'cloud-secret-ui.png') });
    const revoked = actionResponse('revokeSecret');
    page.once('dialog', (dialog) => dialog.accept());
    await secretRow.getByRole('button', { name: 'Revoke cloud secret', exact: true }).click();
    await revoked;
    const afterRevoke = await cloud({ action: 'listSecrets' });
    assert.equal(afterRevoke.find((row) => row.id === secret.id)?.status, 'revoked');
    await assert.rejects(() => cloud({ action: 'createRun', deploymentId, input: {}, requestKey: `qa-desktop-revoked-${project.id}` }));
    const maintenanceResponse = actionResponse('getSecretMaintenanceStatus');
    await secretGroup.getByRole('button', { name: 'Credential maintenance', exact: true }).click();
    await maintenanceResponse;
    await secretGroup.locator('dl[aria-label="Credential maintenance"]').waitFor();
    const maintenance = await cloud({ action: 'getSecretMaintenanceStatus' });
    assert.equal(typeof maintenance.counts.retired, 'number');
    assert(maintenance.counts.retired > 0);
    await cleanupCloud();
    cleanupCloud = null;
    result.cloud = {
      nativeToolInvoked: true,
      uiSecretRotationAndRevocation: true,
      credentialMaintenanceUiObserved: true,
      secretTransport: {
        localReference: true,
        cloudSecretId: secret.id,
        revisionId: bound.id,
        logicalName: logicalNames[0],
        revoked: true,
        newUseRejected: true,
      },
      layer: 'desktop-sidecar-RPC-real-API-Redis-worker-persistence',
      runId,
      status: run.status,
      modelTransport: 'deterministic-fixture',
      uiObserved: true,
      localCredentialsUsed: false,
    };
  }
  await writeFile(path.join(out, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  if (page) {
    await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    await writeFile(
      path.join(out, 'failure.json'),
      JSON.stringify(
        {
          error: String(error),
          remoteRequestDiagnostics,
          rendererFetchFailures: await page.evaluate(() => window.qaFetchFailures ?? []),
          sidecarIdentity: await sidecarClient?.userSettingsRouter.queryUserSettings
            .query()
            .then((settings) => ({ activeAccountId: settings.activeAccountId, matchesFixture: settings.activeAccountId === session?.userId }))
            .catch(() => ({ queryFailed: true })),
          connectionMetadata: await page.evaluate(() => ({
            hasTenant: Boolean(localStorage.getItem('lilka:active-tenant-id')),
            tenantId: localStorage.getItem('lilka:active-tenant-id'),
            revision: localStorage.getItem('lilka:remote-session-client-revision'),
            selectValue: document.querySelector('select[aria-label="Active organization"]')?.value,
          })),
          url: page.url(),
          body: await page
            .locator('body')
            .innerText()
            .catch(() => ''),
        },
        null,
        2,
      ),
    );
  }
  throw error;
} finally {
  if (cleanupCloud) await cleanupCloud().catch(() => {});
  await browser?.close().catch(() => {});
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await rm(temp, { recursive: true, force: true });
}
