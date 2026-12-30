import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { demoDefaults, startDemoInstance } from '../demo/instance.mjs';
import { isPortOpen } from '../demo/ports.mjs';

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

/**
 * Captures the real 2x product screenshots used by the Lilka website against
 * the isolated `harness-engineer` demo instance. Writes both PNG and WebP files.
 *
 *   LILKA_DEMO_FRESH=1 LILKA_DEMO_SKIP_CONVERSATION=1 LILKA_DEMO_ACP=none bun src/infrastructure/repo/scripts/website/screenshots/capture.mjs
 *
 * Output: src/client/website/public/images/<name>-current.{png,webp} (2x device pixels).
 */
const outputRoot = resolve('src/client/website/public/images');
const width = 1440;
const height = 900;
const scale = 2;

const shots = {
  lines: {
    name: 'lilka-lines-current',
    path: (ids) => `/projects/${ids.projectId}/work?view=agencies&agency=${ids.agencyId}`,
    storage: { 'lilka:work:filesPanelWidth': '1100' },
  },
  workflow: {
    name: 'lilka-workflow-current',
    path: (ids) => `/projects/${ids.projectId}/harness/resources/lines/${ids.agencyId}/flow`,
  },
  hooks: {
    name: 'lilka-hooks-current',
    path: () => '/projects?view=console&section=hooks',
    async prepare(page) {
      const scopeSelect = page.locator('select').first();
      if ((await scopeSelect.count()) > 0 && (await scopeSelect.isVisible().catch(() => false))) {
        const options = await scopeSelect.locator('option').allTextContents();
        const harnessOption = options.find((text) => text.includes('harness-engineer'));
        if (harnessOption) {
          await scopeSelect.selectOption({ label: harnessOption }).catch(() => undefined);
          await sleep(800);
        }
      }
      const firstRow = page.getByText('guard_destructive_shell').first();
      if ((await firstRow.count()) > 0 && (await firstRow.isVisible().catch(() => false))) {
        await firstRow.click().catch(() => undefined);
        await sleep(400);
      }
    },
  },
  gitDiff: {
    name: 'lilka-git-diff-current',
    path: (ids) => `/projects/${ids.projectId}/work`,
    storage: { 'lilka:work:filesPanelWidth': '1120' },
    async prepare(page) {
      const fileVisible = async () =>
        await page
          .getByText(/send-task\.ts/i)
          .first()
          .isVisible()
          .catch(() => false);
      if (!(await fileVisible())) {
        const shortcut = page.getByRole('button', { name: 'Git diff' }).first();
        if ((await shortcut.count()) > 0 && (await shortcut.isVisible().catch(() => false))) {
          await shortcut.click().catch(() => undefined);
          await sleep(900);
        }
      }
      await page
        .getByText(/send-task\.ts/i)
        .first()
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
      await sleep(500);
    },
  },
  workspace: {
    name: 'lilka-workspace-current',
    path: (ids) => `/projects/${ids.projectId}/work`,
    storage: { 'lilka:work:filesPanelWidth': '1120' },
    async prepare(page) {
      const filesBtn = page.locator('.lk-work-aux-segment[data-view="files"] button').first();
      if ((await filesBtn.count()) > 0 && (await filesBtn.isVisible().catch(() => false))) {
        await filesBtn.click().catch(() => undefined);
        await sleep(700);
      }
      const sendTaskFile = page.getByText('send-task.ts').first();
      if (!(await sendTaskFile.isVisible().catch(() => false))) {
        const srcFolder = page.getByText('src', { exact: true }).first();
        if ((await srcFolder.count()) > 0 && (await srcFolder.isVisible().catch(() => false))) {
          await srcFolder.click().catch(() => undefined);
          await sleep(500);
        }
      }
      await sendTaskFile.waitFor({ timeout: 10_000 }).catch(() => undefined);
      if (await sendTaskFile.isVisible().catch(() => false)) {
        await sendTaskFile.click().catch(() => undefined);
        await sleep(1_200);
      }
    },
  },
  knowledge: {
    name: 'lilka-knowledge-current',
    path: (ids) => `/projects/${ids.projectId}/harness/resources/knowledge`,
    async prepare(page) {
      const labItem = page.getByText('Harness Architecture').first();
      if ((await labItem.count()) > 0 && (await labItem.isVisible().catch(() => false))) {
        await labItem.click().catch(() => undefined);
        await sleep(700);
      }
    },
  },
  models: {
    name: 'lilka-models-current',
    path: () => '/projects?view=console&section=models',
  },
  ambient: {
    name: 'lilka-ambient-current',
    path: () => '/projects?view=settings&section=handoff',
  },
};

function convertPngToWebp(pngPath, webpPath) {
  const cwebp = spawnSync('cwebp', ['-quiet', '-q', '86', '-resize', '1440', '900', pngPath, '-o', webpPath], { stdio: 'pipe', encoding: 'utf8' });
  if (cwebp.status === 0 && existsSync(webpPath)) return;
  const ffmpeg = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', pngPath, '-vf', 'scale=1440:900', '-quality', '84', webpPath], {
    stdio: 'pipe',
    encoding: 'utf8',
  });
  if (ffmpeg.status === 0 && existsSync(webpPath)) return;
  throw new Error(`Failed to generate WebP ${webpPath}: ${cwebp.stderr || ffmpeg.stderr || 'cwebp/ffmpeg unavailable'}`);
}

const selected = process.argv.slice(2).filter((argument) => !argument.startsWith('-'));
const names = selected.length ? selected : Object.keys(shots);
for (const name of names) {
  if (!shots[name]) throw new Error(`Unknown shot "${name}". Available: ${Object.keys(shots).join(', ')}`);
}

const idsPath = join(resolve(demoDefaults.root), 'demo-ids.json');
const fresh = process.env.LILKA_DEMO_FRESH === '1';
let instance = null;
let ids;
if (!fresh && (await isPortOpen(demoDefaults.serverPort)) && (await isPortOpen(demoDefaults.vitePort)) && existsSync(idsPath)) {
  ids = JSON.parse(readFileSync(idsPath, 'utf8'));
  process.stdout.write(`[shots] reusing demo instance on :${demoDefaults.serverPort}/:${demoDefaults.vitePort}\n`);
} else {
  instance = await startDemoInstance({ fresh });
  ids = instance.ids;
}
const baseUrl = `http://localhost:${demoDefaults.vitePort}`;

mkdirSync(outputRoot, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const name of names) {
    const shot = shots[name];
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: 'dark' });
    const storageEntries = [['lilka:theme', 'dark'], ['lilka:lang', 'en'], ...Object.entries(shot.storage ?? {})];
    await context.addInitScript((entries) => {
      for (const [key, value] of entries) {
        try {
          window.localStorage.setItem(key, value);
        } catch {}
      }
    }, storageEntries);
    const page = await context.newPage();
    await page.goto(`${baseUrl}${shot.path(ids)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
    await sleep(1_200);
    await shot.prepare?.(page);
    const pngFile = join(outputRoot, `${shot.name}.png`);
    const webpFile = join(outputRoot, `${shot.name}.webp`);
    await page.screenshot({ path: pngFile, animations: 'disabled' });
    convertPngToWebp(pngFile, webpFile);
    process.stdout.write(`[shots] ${name}: ${shot.name}.png + ${shot.name}.webp\n`);
    await context.close();
  }
} finally {
  await browser.close().catch(() => undefined);
  if (instance) await instance.stop();
}
