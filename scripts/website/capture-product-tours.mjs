import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  connectCdp,
  getRendererPage,
  prepareProjectsHub,
  sleep,
  startElectron,
  viteUrl,
  waitForPort,
} from './lib/electron-capture.mjs';

const manifest = JSON.parse(readFileSync(resolve('scripts/website/demo-project/manifest.json'), 'utf8'));
const ids = manifest.placeholders;
const PROJECT_ID = process.env.LILKA_WEBSITE_PROJECT_ID ?? 'f6421a52-2c07-4d92-90fc-d5e770ea6e7b';
const AGENT_ID = process.env.LILKA_WEBSITE_AGENT_ID ?? '6245d7c1-1050-4304-b220-f742a783f972';
const AGENCY_ID = process.env.LILKA_WEBSITE_AGENCY_ID ?? '721e04c9-668b-4be0-80aa-c989d728d20f';
const CONVERSATION_ID = process.env.LILKA_WEBSITE_CONVERSATION_ID ?? '1cc61683-e849-414a-b24b-52f189a4d4e4';

const toursRoot = resolve('src/client/website/public/assets/tours');

const tours = {
  'section-04-visibility': [
    {
      file: 'overview.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agents/${AGENT_ID}/capabilities`,
      waitFor: /Capabilities|Skills|Tools/i,
    },
    {
      file: 'prompt.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agents/${AGENT_ID}/prompt`,
      waitFor: /Prompt|System/i,
    },
    {
      file: 'tools.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agents/${AGENT_ID}/capabilities`,
      waitFor: /Tools|Skills|MCP/i,
      setup: async (page) => {
        const tools = page.getByRole('button', { name: /^Tools$/i });
        if (await tools.count()) await tools.first().click();
      },
    },
    {
      file: 'inspector.png',
      url: `/projects/${PROJECT_ID}/work?conversation=${CONVERSATION_ID}`,
      waitFor: /./,
      setup: async (page) => {
        await page.evaluate(() => {
          localStorage.setItem('lilka:codeSidebarHidden', 'false');
        });
        const debug = page.getByRole('button', { name: /inspector|debug|inspecionar/i });
        if (await debug.count()) await debug.first().click();
      },
    },
  ],
  'section-03-agencies': [
    {
      file: 'chat.png',
      url: `/projects/${PROJECT_ID}/work?conversation=${CONVERSATION_ID}`,
      waitFor: /./,
      setup: async (page) => {
        await page.evaluate(() => {
          localStorage.setItem('lilka:codeSidebarHidden', 'true');
        });
      },
    },
    {
      file: 'handoff.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agencies/${AGENCY_ID}/flow`,
      waitFor: /Memory|evidence|Selecionar|Select/i,
    },
  ],
  'section-01-hero': [
    {
      file: 'flow.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agencies/${AGENCY_ID}/flow`,
      waitFor: /Memory|evidence|Selecionar|Select/i,
    },
    {
      file: 'step.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agencies/${AGENCY_ID}/flow`,
      waitFor: /Memory|evidence|Selecionar|Select/i,
    },
  ],
  'section-05-permissions': [
    {
      file: 'capabilities.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agents/${AGENT_ID}/capabilities`,
      waitFor: /Capabilities|Tools|Skills/i,
    },
    {
      file: 'toggles.png',
      url: `/projects/${PROJECT_ID}/harness/workshop/agents/${AGENT_ID}/capabilities`,
      waitFor: /Tools|Skills|MCP/i,
      setup: async (page) => {
        const tools = page.getByRole('button', { name: /^Tools$/i });
        if (await tools.count()) await tools.first().click();
      },
    },
  ],
};

async function captureFrame(page, outputPath, shot) {
  const target = shot.url.startsWith('http') ? shot.url : `${viteUrl}${shot.url}`;
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 45_000 }).catch(() => undefined);
  if (shot.setup) await shot.setup(page);
  if (shot.waitFor) {
    await page.getByText(shot.waitFor).first().waitFor({ state: 'visible', timeout: 90_000 }).catch(() => undefined);
  }
  await sleep(800);
  await page.screenshot({ path: outputPath, type: 'png', animations: 'disabled' });
  process.stdout.write(`[capture] ${outputPath}\n`);
}

const selected = process.argv[2];
const slugs = selected ? [selected] : Object.keys(tours);

await waitForPort(5173, 120_000);

const electronProcess = startElectron();
let browser;

try {
  await waitForPort(Number(process.env.LILKA_SCREENSHOT_CDP_PORT ?? 9222), 60_000);
  browser = await connectCdp();
  const page = await getRendererPage(browser);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepareProjectsHub(page);

  for (const slug of slugs) {
    const framesDir = resolve(toursRoot, slug, 'frames');
    await mkdir(framesDir, { recursive: true });
    const manifestLines = [];
    for (const shot of tours[slug]) {
      const outputPath = resolve(framesDir, shot.file);
      try {
        await captureFrame(page, outputPath, shot);
        manifestLines.push(shot.file);
      } catch (error) {
        process.stderr.write(`[capture] failed ${slug}/${shot.file}: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
    await writeFile(resolve(framesDir, '.manifest'), `${manifestLines.join('\n')}\n`);
    process.stdout.write(`[capture] ${slug}: ${manifestLines.length} frame(s)\n`);
  }
} finally {
  if (browser) await browser.close().catch(() => undefined);
  electronProcess.kill('SIGTERM');
  await new Promise((resolveDone) => electronProcess.once('exit', resolveDone));
}
