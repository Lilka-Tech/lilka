import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';

const durationMs = Number.parseInt(process.env.LILKA_SOAK_DURATION_MS ?? String(30 * 60_000), 10);
const intervalMs = Number.parseInt(process.env.LILKA_SOAK_INTERVAL_MS ?? '30000', 10);
const maxHeapSlopeMiBPerHour = Number.parseFloat(process.env.LILKA_SOAK_MAX_HEAP_SLOPE_MIB_HOUR ?? '96');
const maxRssSlopeMiBPerHour = Number.parseFloat(process.env.LILKA_SOAK_MAX_RSS_SLOPE_MIB_HOUR ?? '160');
const endpoint = `http://127.0.0.1:${process.env.LILKA_SOAK_CDP_PORT ?? process.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT ?? '9222'}`;

if (![durationMs, intervalMs, maxHeapSlopeMiBPerHour, maxRssSlopeMiBPerHour].every((value) => Number.isFinite(value) && value > 0)) {
  throw new Error('Soak duration, interval and slope budgets must be positive numbers');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slopePerHour = (samples, key) => {
  if (samples.length < 2) return 0;
  const first = samples[0];
  const last = samples.at(-1);
  return (((last[key] - first[key]) / Math.max(1, last.elapsedMs - first.elapsedMs)) * 3_600_000) / 1024 / 1024;
};

function electronRssBytes(processIds) {
  if (!processIds.length) return 0;
  const output = execFileSync('ps', ['-o', 'rss=', '-p', processIds.join(',')], { encoding: 'utf8' });
  return output.split('\n').reduce((sum, value) => sum + (Number.parseInt(value.trim(), 10) || 0), 0) * 1024;
}

async function connect() {
  const deadline = Date.now() + 120_000;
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

const browser = await connect();
const startedAt = Date.now();
const samples = [];
const coverage = {
  chatGenerations: 0,
  taskStreams: 0,
  debuggerCycles: 0,
  monacoCycles: 0,
  ptyCycles: 0,
};
let terminalCreated = false;
let taskStarted = false;

try {
  const context = browser.contexts()[0];
  const page = context.pages().find((candidate) => candidate.url().includes('localhost:5173')) ?? context.pages()[0];
  if (!page) throw new Error('No Electron renderer page is exposed through CDP');
  if (!page.url().includes('/projects/')) {
    const preferredProject = page
      .getByText(process.env.LILKA_SOAK_PROJECT ?? 'LLM Compression', {
        exact: true,
      })
      .first();
    await preferredProject.waitFor({ state: 'visible', timeout: 60_000 });
    await preferredProject.click();
  }
  const projectNav = page.getByRole('navigation', {
    name: 'Superfícies do projeto',
  });
  await projectNav.waitFor({ state: 'visible', timeout: 60_000 });

  const navigate = async (label) => {
    await projectNav.getByRole('link', { name: label, exact: true }).click();
    await page.waitForFunction(
      (name) => document.querySelector('nav[aria-label="Superfícies do projeto"] a[aria-current="page"]')?.textContent?.trim() === name,
      label,
    );
  };

  // Start one real chat generation. Subsequent cycles observe it and exercise
  // route suspension without flooding the configured model provider.
  await navigate('Chat');
  const composer = page.locator('textarea').last();
  const send = page.getByRole('button', { name: 'Enviar', exact: true });
  if ((await composer.count()) && (await send.count())) {
    await composer.fill(process.env.LILKA_SOAK_CHAT_PROMPT ?? 'Responda somente LILKA_SOAK_OK.');
    await send.click();
    coverage.chatGenerations += 1;
  }

  while (Date.now() - startedAt < durationMs) {
    await navigate('Cowork');
    const newTerminal = page.getByRole('button', { name: 'Novo terminal' });
    if (!terminalCreated && (await newTerminal.isEnabled().catch(() => false))) {
      await newTerminal.click();
      await page.waitForTimeout(300);
      terminalCreated = true;
    }
    if (terminalCreated) {
      await page.keyboard.type(`printf 'LILKA_SOAK_${coverage.ptyCycles + 1}\\n'\n`);
      coverage.ptyCycles += 1;
    }
    if (await page.locator('.monaco-editor').count()) coverage.monacoCycles += 1;

    await page
      .getByRole('button', { name: 'Tasks', exact: true })
      .click()
      .catch(() => undefined);
    if (!taskStarted) {
      const newTask = page.getByRole('button', {
        name: 'Nova task',
        exact: true,
      });
      if (await newTask.isVisible().catch(() => false)) {
        await newTask.click();
        const taskInput = page.getByPlaceholder('Contexto, comando ou dados para a tarefa');
        if (await taskInput.isVisible().catch(() => false)) {
          await taskInput.fill(process.env.LILKA_SOAK_TASK_PROMPT ?? 'Responda somente LILKA_SOAK_TASK_OK.');
          await page.getByRole('button', { name: 'Executar task', exact: true }).click();
          taskStarted = true;
          coverage.taskStreams += 1;
        }
      }
    }
    const runningText = await page.locator('body').innerText();
    if (/Executando|running|Aguardando atividade dos agentes/i.test(runningText)) coverage.taskStreams += 1;

    await navigate('Chat');
    const moreActions = page.getByRole('button', { name: 'Mais ações da conversa' }).first();
    if (await moreActions.isVisible().catch(() => false)) {
      await moreActions.click();
      const inspect = page.getByText('Ver atividade', { exact: true });
      if (await inspect.isVisible().catch(() => false)) {
        await inspect.click();
        await page.getByText('Atividade', { exact: true }).waitFor({ timeout: 10_000 });
        await page.getByRole('button', { name: 'Fechar atividade' }).click();
        coverage.debuggerCycles += 1;
      }
    }

    const cdp = await browser.newBrowserCDPSession();
    const processInfo = await cdp.send('SystemInfo.getProcessInfo');
    const electronProcesses = processInfo.processInfo.filter((process) => ['browser', 'renderer', 'GPU'].includes(process.type));
    samples.push({
      elapsedMs: Date.now() - startedAt,
      heapBytes: await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0),
      rssBytes: electronRssBytes(electronProcesses.map((process) => process.id)),
      processIds: electronProcesses.map((process) => process.id),
    });
    await sleep(Math.min(intervalMs, Math.max(0, durationMs - (Date.now() - startedAt))));
  }

  const heapSlopeMiBPerHour = slopePerHour(samples, 'heapBytes');
  const rssSlopeMiBPerHour = slopePerHour(samples, 'rssBytes');
  const initialProcesses = new Set(samples[0]?.processIds ?? []);
  const unexpectedProcessIds = (samples.at(-1)?.processIds ?? []).filter((pid) => !initialProcesses.has(pid));
  const result = {
    durationMs: Date.now() - startedAt,
    intervalMs,
    coverage,
    heapSlopeMiBPerHour,
    rssSlopeMiBPerHour,
    unexpectedProcessIds,
    samples,
  };
  console.log(JSON.stringify(result, null, 2));
  if (Object.values(coverage).some((count) => count === 0)) {
    throw new Error(
      'Soak fixture did not exercise every required workload. Use a project with an available chat agent, linked agency, source file and terminal.',
    );
  }
  if (heapSlopeMiBPerHour > maxHeapSlopeMiBPerHour || rssSlopeMiBPerHour > maxRssSlopeMiBPerHour) {
    throw new Error('Soak memory slope exceeded its configured budget');
  }
  if (unexpectedProcessIds.length) throw new Error(`Unexpected Electron processes remained active: ${unexpectedProcessIds.join(', ')}`);
} finally {
  await browser.close();
}
