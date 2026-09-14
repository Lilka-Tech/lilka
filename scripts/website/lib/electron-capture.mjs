import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { connect as netConnect } from 'node:net';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);

export const root = process.cwd();
export const electronBinary = require('electron');
export const mainOutput = resolve(root, 'src/client/lilka/dist-electron/main.js');
export const cdpPort = process.env.LILKA_SCREENSHOT_CDP_PORT ?? process.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT ?? '9222';
export const endpoint = `http://localhost:${cdpPort}`;
export const viteUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';

export const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

export function isPortOpen(port) {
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

export async function waitForPort(port, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for port ${port}`);
}

export function startElectron() {
  return spawn(electronBinary, [mainOutput, '--no-sandbox'], {
    cwd: root,
    env: {
      ...process.env,
      LILKA_PERFORMANCE_SMOKE_CDP_PORT: cdpPort,
      VITE_DEV_SERVER_URL: viteUrl,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export async function connectCdp() {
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

export async function getRendererPage(browser) {
  const context = browser.contexts()[0];
  if (!context) throw new Error('No browser context from Electron CDP');
  const page = context.pages().find((candidate) => candidate.url().includes('localhost:5173')) ?? context.pages()[0];
  if (!page) throw new Error('No Electron renderer page is exposed through CDP');
  return page;
}

export async function prepareProjectsHub(page) {
  await page.goto(`${viteUrl}/projects`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45_000 }).catch(() => undefined);
}
