import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createTRPCClient, httpLink } from '@trpc/client';

const root = process.cwd();
const appRoot = process.env.LILKA_PACKAGED_APP_ROOT ?? path.join(root, 'dist-electron-out', 'mac-arm64', 'Lilka.app');
const executable = process.platform === 'darwin' ? path.join(appRoot, 'Contents', 'MacOS', 'Lilka') : appRoot;
if (!existsSync(executable)) throw new Error(`Packaged Electron executable not found: ${executable}`);
const temp = await mkdtemp(path.join(tmpdir(), 'lilka-portable-electron-'));
const data = path.join(temp, 'data');
const migratable = path.join(temp, 'migratable');
const conflicted = path.join(temp, 'conflicted');
const outside = path.join(temp, 'outside.md');
const cdpPort =
  process.env.LILKA_PORTABLE_SMOKE_CDP_PORT ??
  String(
    await new Promise((resolve, reject) => {
      const server = createServer();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        server.close((error) => (error ? reject(error) : resolve(port)));
      });
    }),
  );
await Promise.all([
  mkdir(path.join(migratable, '.lilka', 'resources', 'guides'), { recursive: true }),
  mkdir(path.join(conflicted, '.lilka'), { recursive: true }),
]);
await writeFile(path.join(migratable, '.lilka', 'resources', 'guides', 'release.md'), '# Release safely\n');
await writeFile(outside, 'outside portable boundary\n');
await symlink(outside, path.join(conflicted, '.lilka', 'unsafe-link.md'));
for (const workspace of [migratable, conflicted]) {
  const initialized = Bun.spawnSync(['git', 'init', '--quiet', workspace]);
  if (initialized.exitCode !== 0) throw new Error(`Could not initialize smoke Git repository at ${workspace}: ${initialized.stderr}`);
}

const child = spawn(executable, [], {
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, LILKA_DATA_DIR: data, LILKA_PERFORMANCE_SMOKE_CDP_PORT: cdpPort, LILKA_COMPACT_LOGS: 'true' },
});
let stdout = '';
let stderr = '';
child.stdout.on('data', (value) => (stdout += value.toString()));
child.stderr.on('data', (value) => (stderr += value.toString()));

const deadline = Date.now() + 120_000;
let browser;
try {
  while (!browser && Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Packaged Electron exited early (${child.exitCode})\n${stdout}\n${stderr}`);
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!browser) throw new Error(`Packaged Electron CDP did not start\n${stdout}\n${stderr}`);
  let context;
  let page;
  while (!page && Date.now() < deadline) {
    context = browser.contexts()[0];
    page = context?.pages()[0];
    if (!page) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!page) throw new Error(`Packaged Electron renderer did not open\n${stdout}\n${stderr}`);
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(() => Boolean(window.electronAPI?.isElectron && window.electronAPI?.localServerUrl), null, { timeout: 60_000 });
  // This isolated local fixture exercises portable resources, not remote OAuth.
  // The UI now requires an explicit local account even though the sidecar is ready.
  await page.evaluate(() =>
    localStorage.setItem('lilka:mock-user', JSON.stringify({ name: 'Portable QA', email: 'portable-qa@lilka.local', provider: 'email' })),
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('domcontentloaded');
  const endpoint = await page.evaluate(() => window.electronAPI.localServerUrl);
  const client = createTRPCClient({ links: [httpLink({ url: `${endpoint}/trpc` })] });
  const migrationProject = await client.projectRouter.createProject.mutate({
    name: 'Portable migration packaged smoke',
    localFolderPath: migratable,
    useRtk: false,
  });
  const conflictProject = await client.projectRouter.createProject.mutate({
    name: 'Portable conflict packaged smoke',
    localFolderPath: conflicted,
    useRtk: false,
  });

  const openGeneral = async (projectId) => {
    await page.evaluate((id) => {
      location.hash = `#/projects/${id}/harness/settings/general`;
    }, projectId);
    await page.waitForFunction((id) => location.hash.includes(id), projectId);
    await page
      .getByRole('switch', { name: /synchron|share|compartilh/i })
      .first()
      .waitFor({ state: 'visible', timeout: 60_000 });
  };

  await openGeneral(migrationProject.id);
  // v0 intentionally rejects legacy migration; .agents sharing is the supported UI contract.
  if (await page.getByRole('button', { name: /migrar|migrate/i }).count()) throw new Error('Unexpected legacy migration control in current Settings');
  const assertMigrationUnsupported = async (projectId) => {
    for (const operation of [
      () => client.harnessRouter.previewPortableMigration.query({ projectId }),
      () => client.harnessRouter.executePortableMigration.mutate({ projectId }),
    ]) {
      let rejection;
      try {
        await operation();
      } catch (error) {
        rejection = error;
      }
      if (!rejection || !/não está disponível na v0/.test(rejection.message))
        throw new Error(`Legacy migration did not report its v0 unsupported contract: ${rejection?.message}`);
    }
  };
  await assertMigrationUnsupported(migrationProject.id);
  const initialToggle = page.getByRole('switch', { name: /synchron|share|compartilh/i }).first();
  if ((await initialToggle.getAttribute('aria-checked')) !== 'false') throw new Error('Fresh project unexpectedly has sharing enabled');
  const enableResponsePromise = page.waitForResponse((response) => response.url().includes('harnessRouter.setSharing'), { timeout: 30_000 });
  await initialToggle.click();
  const enableResponse = await enableResponsePromise;
  if (!enableResponse.ok()) throw new Error(`Synchronization enable request failed: ${await enableResponse.text()}`);
  await page.waitForFunction((element) => element?.getAttribute('aria-checked') === 'true', await initialToggle.elementHandle());
  if (!existsSync(path.join(migratable, '.agents', 'lilka.json'))) throw new Error('Sharing did not create its .agents manifest');
  const matchingSwitch = page.getByRole('switch', { name: /synchron|share|compartilh/i }).first();
  let toggle = matchingSwitch;
  await toggle.waitFor({ state: 'visible' });
  if ((await toggle.getAttribute('aria-checked')) !== 'true') throw new Error('Synchronization toggle was not enabled after enabling .agents sharing');
  const disableResponsePromise = page.waitForResponse((response) => response.url().includes('harnessRouter.setSharing'), { timeout: 30_000 });
  await toggle.click();
  const disableResponse = await disableResponsePromise;
  if (!disableResponse.ok()) throw new Error(`Synchronization disable request failed: ${await disableResponse.text()}`);
  await page.waitForFunction((element) => element?.getAttribute('aria-checked') === 'false', await toggle.elementHandle());
  const disabledProject = await client.projectRouter.queryProjectById.query({ id: migrationProject.id });
  if (disabledProject?.harnessSharingEnabled) throw new Error('Synchronization remained enabled after UI disable');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('domcontentloaded');
  const refreshedMatchingSwitch = page.getByRole('switch', { name: /synchron|share|compartilh/i }).first();
  toggle = refreshedMatchingSwitch;
  await toggle.waitFor({ state: 'visible' });
  if ((await toggle.getAttribute('aria-checked')) !== 'false') {
    const switches = await page
      .getByRole('switch')
      .evaluateAll((items) =>
        items.map((item) => ({ name: item.getAttribute('aria-label'), checked: item.getAttribute('aria-checked'), text: item.textContent })),
      );
    throw new Error(`Synchronization toggle did not retain the disabled state after reload: ${JSON.stringify(switches)}`);
  }
  const reenableResponsePromise = page.waitForResponse((response) => response.url().includes('harnessRouter.setSharing'), { timeout: 30_000 });
  await toggle.click();
  const reenableResponse = await reenableResponsePromise;
  if (!reenableResponse.ok()) throw new Error(`Synchronization re-enable request failed: ${await reenableResponse.text()}`);
  await page.waitForFunction((element) => element?.getAttribute('aria-checked') === 'true', await toggle.elementHandle());
  let reenabledProject;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    reenabledProject = await client.projectRouter.queryProjectById.query({ id: migrationProject.id });
    if (reenabledProject?.harnessSharingEnabled) break;
    await page.waitForTimeout(100);
  }
  if (!reenabledProject?.harnessSharingEnabled) {
    const alerts = await page.getByRole('alert').allTextContents();
    throw new Error(`Synchronization did not re-enable from the packaged UI: ${alerts.join(' | ')}; response=${await reenableResponse.text()}`);
  }

  await openGeneral(conflictProject.id);
  if (await page.getByRole('button', { name: /migrar|migrate/i }).count()) throw new Error('Unexpected legacy migration control in current Settings');
  await assertMigrationUnsupported(conflictProject.id);
  if ((await readFile(outside, 'utf8')) !== 'outside portable boundary\n') throw new Error('Unsafe migration changed an outside file');
  if ((await readFile(path.join(migratable, '.lilka', 'resources', 'guides', 'release.md'), 'utf8')) !== '# Release safely\n')
    throw new Error('Migration did not preserve the legacy source');

  console.log(
    JSON.stringify(
      {
        packaged: true,
        executable,
        rendererProtocol: new URL(page.url()).protocol,
        migration: { validationLayer: 'packaged-sidecar-api', state: 'unsupported-v0', previewRejected: true, executionRejected: true },
        synchronization: { disabled: !disabledProject?.harnessSharingEnabled, reenabled: reenabledProject?.harnessSharingEnabled },
        conflict: { projectId: conflictProject.id, rejectedByApi: true, legacyMigrationUi: 'not-exposed', outsideFilePreserved: true },
      },
      null,
      2,
    ),
  );
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) {
    const evidence = await page.evaluate(() => ({ url: location.href, title: document.title, body: document.body.innerText.slice(0, 12000) }));
    await mkdir(path.join(root, 'output/playwright'), { recursive: true });
    await writeFile(path.join(root, 'output/playwright/portable-packaged-failure.json'), JSON.stringify(evidence, null, 2));
    await page.screenshot({ path: path.join(root, 'output/playwright/portable-packaged-failure.png') });
  }
  throw error;
} finally {
  await browser?.close().catch(() => undefined);
  if (child.exitCode === null) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 10_000))]);
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
  }
  const mainLog = path.join(data, 'logs', 'lilka-main.log');
  if (existsSync(mainLog) && child.exitCode && child.exitCode !== 0) stderr += `\n${await readFile(mainLog, 'utf8')}`;
  await rm(temp, { recursive: true, force: true });
}
