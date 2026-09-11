import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';

const cdpPort = process.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT ?? '9222';
const cycles = Number.parseInt(process.env.LILKA_PERFORMANCE_SMOKE_CYCLES ?? '10', 10);
const endpoint = `http://127.0.0.1:${cdpPort}`;

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] ?? 0;
}

function processRss(processIds) {
  if (processIds.length === 0) return null;
  try {
    const output = execFileSync('ps', ['-o', 'pid=,rss=,command=', '-p', processIds.join(',')], { encoding: 'utf8' });
    const rows = output
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
        return match
          ? {
              pid: Number(match[1]),
              rssKiB: Number(match[2]),
              command: match[3],
            }
          : null;
      })
      .filter(Boolean);
    return { totalKiB: rows.reduce((sum, row) => sum + row.rssKiB, 0), rows };
  } catch {
    return null;
  }
}

async function waitForCdp(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await chromium.connectOverCDP(endpoint);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`Electron CDP did not become ready at ${endpoint}: ${lastError}`);
}

const browser = await waitForCdp();
try {
  console.error(`[workspace-perf] connected to ${endpoint}`);
  const context = browser.contexts()[0];
  const page = context.pages().find((candidate) => candidate.url().includes('localhost:5173')) ?? context.pages()[0];
  if (!page) throw new Error('No Electron renderer page was exposed through CDP');
  console.error(`[workspace-perf] renderer ${page.url()}`);

  await page.waitForLoadState('domcontentloaded');
  if (!page.url().includes('/projects/')) {
    const preferredProject = page.getByText(process.env.LILKA_PERFORMANCE_SMOKE_PROJECT ?? 'LLM Compression', { exact: true }).first();
    await preferredProject.waitFor({ state: 'visible', timeout: 60_000 }).catch(() => undefined);
    if ((await preferredProject.count()) === 0) throw new Error('Open a project before running the workspace navigation smoke');
    await preferredProject.click();
    console.error('[workspace-perf] selected project');
  }
  await page.waitForSelector('nav[aria-label="Superfícies do projeto"]', {
    timeout: 60_000,
  });
  console.error('[workspace-perf] project navigation ready');
  await page.evaluate(() => {
    if (window.__lilkaPerformanceSmoke?.routeListener) {
      window.removeEventListener('lilka:workspace-route-performance', window.__lilkaPerformanceSmoke.routeListener);
      window.__lilkaPerformanceSmoke.observer?.disconnect();
    }
    window.__lilkaPerformanceSmoke = { routes: [], longTasks: [] };
    const routeListener = (event) => {
      window.__lilkaPerformanceSmoke.routes.push(event.detail);
    };
    window.__lilkaPerformanceSmoke.routeListener = routeListener;
    window.addEventListener('lilka:workspace-route-performance', routeListener);
    if ('PerformanceObserver' in window && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          window.__lilkaPerformanceSmoke.longTasks.push({
            startTime: entry.startTime,
            duration: entry.duration,
          });
      });
      observer.observe({ type: 'longtask', buffered: true });
      window.__lilkaPerformanceSmoke.observer = observer;
    }
  });

  const titlebar = page.getByRole('navigation', {
    name: 'Superfícies do projeto',
  });
  const navigate = async (label) => {
    const link = titlebar.getByRole('link', { name: label, exact: true });
    const startedAt = performance.now();
    await link.click({ timeout: 15_000 });
    await link.waitFor({ state: 'visible' });
    await page.waitForFunction(
      (name) => document.querySelector(`nav[aria-label="Superfícies do projeto"] a[aria-current="page"]`)?.textContent?.trim() === name,
      label,
    );
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    console.error(`[workspace-perf] ${label}`);
    return performance.now() - startedAt;
  };

  await navigate('Chat');
  const changesPanelHeading = page.getByText('Alterações', { exact: true });
  await changesPanelHeading
    .first()
    .waitFor({ state: 'visible', timeout: 5_000 })
    .catch(() => undefined);
  const changesPanel = await changesPanelHeading.count();
  const baseline = await page.evaluate(() => ({
    domNodes: document.querySelectorAll('*').length,
    heapBytes: performance.memory?.usedJSHeapSize ?? null,
  }));

  await navigate('Cowork');
  const newTerminal = page.getByRole('button', { name: 'Novo terminal' });
  let terminalCreated = false;
  await newTerminal.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => undefined);
  await page
    .waitForFunction(
      () => {
        const button = document.querySelector('button[aria-label="Novo terminal"]');
        return button instanceof HTMLButtonElement && !button.disabled;
      },
      null,
      { timeout: 30_000 },
    )
    .catch(() => undefined);
  if (await newTerminal.isEnabled().catch(() => false)) {
    await newTerminal.click();
    await page.waitForTimeout(500);
    terminalCreated = /Terminal \d+/.test(await page.locator('body').innerText());
    if (terminalCreated) {
      await page.keyboard.type("printf 'LILKA_PTY_SURVIVES\\n'\n");
      await page.waitForTimeout(500);
    }
  }

  await page.evaluate(() => {
    window.__lilkaPerformanceSmoke.routes = [];
    window.__lilkaPerformanceSmoke.longTasks = [];
  });

  const driverDurations = [];
  const samples = [];
  for (let cycle = 1; cycle <= cycles; cycle += 1) {
    for (const label of ['Agências', 'Harness', 'Cowork', 'Chat'])
      driverDurations.push({
        cycle,
        to: label,
        durationMs: await navigate(label),
      });
    samples.push({
      cycle,
      ...(await page.evaluate(() => ({
        domNodes: document.querySelectorAll('*').length,
        heapBytes: performance.memory?.usedJSHeapSize ?? null,
      }))),
    });
  }

  await navigate('Cowork');
  const terminalSurvived = !terminalCreated || /Terminal \d+/.test(await page.locator('body').innerText());
  const rendererState = await page.evaluate(() => {
    window.__lilkaPerformanceSmoke.observer?.disconnect();
    return window.__lilkaPerformanceSmoke;
  });
  const cdp = await browser.newBrowserCDPSession();
  const processInfo = await cdp.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] }));
  const electronProcesses = processInfo.processInfo.filter((process) => ['browser', 'renderer', 'GPU'].includes(process.type));
  const rss = processRss(electronProcesses.map((process) => process.id));
  const routeDurations = rendererState.routes.map((route) => route.durationMs);
  const longDurations = rendererState.longTasks.map((task) => task.duration);
  const result = {
    endpoint,
    cycles,
    changesPanelDetected: changesPanel > 0,
    terminal: { created: terminalCreated, survivedHide: terminalSurvived },
    rendererRouteToPaint: {
      count: routeDurations.length,
      p50Ms: percentile(routeDurations, 0.5),
      p95Ms: percentile(routeDurations, 0.95),
      maxMs: Math.max(0, ...routeDurations),
      overBudget: rendererState.routes.filter((route) => !route.withinBudget),
    },
    driverNavigation: {
      count: driverDurations.length,
      p50Ms: percentile(
        driverDurations.map((sample) => sample.durationMs),
        0.5,
      ),
      p95Ms: percentile(
        driverDurations.map((sample) => sample.durationMs),
        0.95,
      ),
      maxMs: Math.max(...driverDurations.map((sample) => sample.durationMs)),
      samples: driverDurations,
    },
    longTasks: {
      count: longDurations.length,
      over100Ms: longDurations.filter((value) => value > 100).length,
      maxMs: Math.max(0, ...longDurations),
      samples: rendererState.longTasks,
    },
    resources: { baseline, samples, rss, processInfo: electronProcesses },
  };
  console.log(JSON.stringify(result, null, 2));
  if (!terminalSurvived) process.exitCode = 2;
  if (result.rendererRouteToPaint.overBudget.length > 0) process.exitCode = 3;
} finally {
  await browser.close();
}
