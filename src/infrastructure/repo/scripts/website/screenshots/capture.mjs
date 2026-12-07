import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { demoDefaults, startDemoInstance } from '../demo/instance.mjs';
import { isPortOpen } from '../demo/ports.mjs';
import { sleep } from '../tours/lib/stage.mjs';

/**
 * Captures the product screenshots used by the marketing site from the real Lilka UI, against the
 * seeded demo instance — the same source of truth as the tours (no hand-mocked art).
 *
 *   bun src/infrastructure/repo/scripts/website/screenshots/capture.mjs               # all shots
 *   bun src/infrastructure/repo/scripts/website/screenshots/capture.mjs chat agents   # a subset
 *   LILKA_DEMO_FRESH=1 ...                                     # wipe and re-seed first
 *
 * Output: src/client/website/public/images/<name>-current.png (2x device pixels).
 * Requires the demo instance (src/infrastructure/repo/scripts/website/demo/instance.mjs); reuses it when already running.
 */
const outputRoot = resolve('src/client/website/public/images');
const width = 1440;
const height = 900;
const scale = 2;

/** Each shot is a page of the real UI. `prepare` may expand/scroll before the capture. */
const shots = {
  chat: {
    name: 'lilka-chat-current',
    path: (ids) => `/projects/${ids.projectId}/work?conversation=${ids.conversationId}`,
  },
  agents: {
    name: 'lilka-agents-current',
    path: (ids) => `/projects/${ids.projectId}/harness/workshop/agents/${ids.agentIds.reviewer}/capabilities`,
    async prepare(page) {
      const tools = page.getByRole('button', { name: /Expand section Tools/ }).first();
      if (await tools.count()) await tools.click().catch(() => undefined);
      await sleep(500);
    },
  },
  harness: {
    name: 'lilka-harness-current',
    path: (ids) => `/projects/${ids.projectId}/harness/workshop/agencies/${ids.agencyId}/flow`,
    storage: { 'lilka:workshopExplorerHidden': 'true' },
  },
};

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
    if (shot.storage) {
      await context.addInitScript((entries) => {
        for (const [key, value] of entries) {
          try {
            window.localStorage.setItem(key, value);
          } catch {}
        }
      }, Object.entries(shot.storage));
    }
    const page = await context.newPage();
    await page.goto(`${baseUrl}${shot.path(ids)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
    await sleep(1_200);
    await shot.prepare?.(page);
    const file = join(outputRoot, `${shot.name}.png`);
    await page.screenshot({ path: file, animations: 'disabled' });
    process.stdout.write(`[shots] ${name}: ${shot.name}.png\n`);
    await context.close();
  }
} finally {
  await browser.close().catch(() => undefined);
  if (instance) await instance.stop();
}
