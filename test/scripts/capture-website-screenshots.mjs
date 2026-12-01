import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { connect as netConnect } from 'node:net';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = process.cwd();
const outputDir = resolve(root, 'src/client/website/public/images');
const cdpPort = process.env.LILKA_SCREENSHOT_CDP_PORT ?? process.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT ?? '9222';
const endpoint = `http://localhost:${cdpPort}`;
const require = createRequire(import.meta.url);
const electronBinary = require('electron');
const mainOutput = resolve(root, 'src/client/lilka/dist-electron/main.js');

const PROJECT_ID = 'f6421a52-2c07-4d92-90fc-d5e770ea6e7b';
const CALEUL_PROJECT_ID = 'bc19faed-7ec3-4325-9448-9fb8791d9fdc';
const AGENT_OPENCODE = '6245d7c1-1050-4304-b220-f742a783f972';
const AGENT_MEMORY_MANAGER = 'd3f2cdb2-7ce3-4740-9d17-bd3bf2e624c9';
const AGENCY_MEMORY_EXTRACTION = '721e04c9-668b-4be0-80aa-c989d728d20f';
const CONVERSATION_CHAT = '1cc61683-e849-414a-b24b-52f189a4d4e4';
const TRIGGER_MEMORY_EXTRACTION = '1e9f69ec-55c7-41a4-94cc-1aa5e5c19d1f';

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function isPortOpen(port) {
  return new Promise((resolvePort) => {
    const socket = netConnect({ host: 'localhost', port: Number(port) }, () => {
      socket.destroy();
      resolvePort(true);
    });
    socket.once('error', () => resolvePort(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolvePort(false);
    });
  });
}

async function waitForPort(port, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for port ${port}`);
}

async function waitForVite() {
  await waitForPort(5173, 120_000);
}

function startElectron() {
  const child = spawn(electronBinary, [mainOutput, '--no-sandbox'], {
    cwd: root,
    env: {
      ...process.env,
      LILKA_PERFORMANCE_SMOKE_CDP_PORT: cdpPort,
      VITE_DEV_SERVER_URL: 'http://localhost:5173',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

async function connect() {
  const deadline = Date.now() + 60_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await chromium.connectOverCDP(endpoint);
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }
  throw new Error(`Electron CDP unavailable at ${endpoint}: ${lastError}`);
}

async function getRendererPage(browser) {
  const context = browser.contexts()[0];
  if (!context) throw new Error('No browser context from Electron CDP');
  const page = context.pages().find((candidate) => candidate.url().includes('localhost:5173')) ?? context.pages()[0];
  if (!page) throw new Error('No Electron renderer page is exposed through CDP');
  return page;
}

async function preparePage(page) {
  await page.goto('http://localhost:5173/projects', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForLoadState('networkidle', { timeout: 45_000 }).catch(() => undefined);
  await page.evaluate(() => {
    localStorage.setItem('lilka:codeSidebarHidden', 'false');
    localStorage.setItem('lilka:codeSidebarTab', 'changes');
  });
}

async function capture(page, filename, { url, waitFor, setup }) {
  const target = url.startsWith('http') ? url : `http://localhost:5173${url}`;
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45_000 }).catch(() => undefined);

  if (setup === 'chatChanges') {
    await page.evaluate(() => {
      localStorage.setItem('lilka:codeSidebarHidden', 'false');
      localStorage.setItem('lilka:codeSidebarTab', 'changes');
    });
    await page.waitForLoadState('networkidle', { timeout: 45_000 }).catch(() => undefined);
    await page
      .getByText(/Renomeado|test\.c|teste\.c|hello world|write|concluída/i)
      .first()
      .waitFor({ state: 'visible', timeout: 90_000 });

    const showChanges = page.getByRole('button', {
      name: /Mostrar alterações|Ocultar alterações/,
    });
    if (await showChanges.count()) {
      const pressed = await showChanges.first().getAttribute('aria-pressed');
      if (pressed !== 'true') await showChanges.first().click();
    }

    const changesTab = page.getByRole('button', {
      name: 'Alterações',
      exact: true,
    });
    if (await changesTab.count()) await changesTab.first().click();
  }

  if (setup === 'marketplaceTaskDev') {
    await page.getByText('Task Development', { exact: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
    await page.getByText('Task Development', { exact: true }).first().click();
    await page.getByRole('heading', { name: 'Task Development' }).waitFor({ state: 'visible', timeout: 30_000 });
  }

  if (waitFor) {
    await page.getByText(waitFor, { exact: false }).first().waitFor({ state: 'visible', timeout: 60_000 });
  }

  await sleep(1000);
  await page.screenshot({
    path: resolve(outputDir, filename),
    type: 'png',
    animations: 'disabled',
  });
  process.stdout.write(`[screenshots] saved ${filename}\n`);
}

const shots = [
  {
    file: 'lilka-agents-current.png',
    url: `/projects/${PROJECT_ID}/harness/workshop/agents/${AGENT_OPENCODE}/overview`,
    waitFor: 'General opencode',
  },
  {
    file: 'lilka-memory-flow-current.png',
    url: `/projects/${PROJECT_ID}/harness/workshop/agencies/${AGENCY_MEMORY_EXTRACTION}/flow`,
    waitFor: 'Selecionar evidências',
  },
  {
    file: 'lilka-memory-agent-current.png',
    url: `/projects/${CALEUL_PROJECT_ID}/harness/workshop/agents/${AGENT_MEMORY_MANAGER}/prompt`,
    waitFor: 'Memory Manager',
  },
  {
    file: 'lilka-memory-trigger-current.png',
    url: `/projects/${CALEUL_PROJECT_ID}/harness/resources/triggers?trigger=${TRIGGER_MEMORY_EXTRACTION}`,
    waitFor: 'Memory Extraction (daily)',
  },
  {
    file: 'lilka-chat-current.png',
    url: `/projects/${PROJECT_ID}/work?conversation=${CONVERSATION_CHAT}`,
    setup: 'chatChanges',
  },
  {
    file: 'lilka-harness-current.png',
    url: `/projects/${PROJECT_ID}/harness/resources/agents`,
    waitFor: 'Agentes vinculados',
  },
  {
    file: 'lilka-marketplace-current.png',
    url: '/marketplace',
    setup: 'marketplaceTaskDev',
  },
];

await mkdir(outputDir, { recursive: true });
await waitForVite();

if (process.env.LILKA_SCREENSHOT_ACTIVATE_TRIGGERS === '1') {
  const { execFileSync } = await import('node:child_process');
  const unifiedRoot = `${process.env.HOME}/.config/lilkatech/lilka`;
  const dataRoot = process.env.LILKA_DATA_DIR ?? (existsSync(unifiedRoot) ? unifiedRoot : `${process.env.HOME}/.lilka`);
  execFileSync('sqlite3', [
    process.env.LILKA_DB_PATH ?? `${dataRoot}/lilka.db`,
    `UPDATE trigger_entity SET isActive = 1 WHERE id = '${TRIGGER_MEMORY_EXTRACTION}';`,
  ]);
}

const selectedShots =
  process.env.LILKA_SCREENSHOT_ONLY?.split(',')
    .map((value) => value.trim())
    .filter(Boolean) ?? null;
const shotsToRun = selectedShots ? shots.filter((shot) => selectedShots.some((token) => shot.file.includes(token))) : shots;

const electronProcess = startElectron();
let browser;

try {
  await waitForPort(cdpPort, 60_000);
  browser = await connect();
  const page = await getRendererPage(browser);
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparePage(page);

  for (const shot of shotsToRun) {
    try {
      await capture(page, shot.file, shot);
    } catch (error) {
      process.stderr.write(`[screenshots] failed ${shot.file}: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  }
} finally {
  if (browser) await browser.close().catch(() => undefined);
  electronProcess.kill('SIGTERM');
  await new Promise((resolveDone) => electronProcess.once('exit', resolveDone));
}
