import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { demoDefaults, startDemoInstance } from '../demo/instance.mjs';
import { isPortOpen } from '../demo/ports.mjs';
import { createTrpc } from '../demo/trpc.mjs';
import { exportRunLedger } from './ledger.mjs';
import { encodeTour, ScreencastRecorder } from './lib/recorder.mjs';
import { openStage, sleep } from './lib/stage.mjs';
import { scenes } from './scenes.mjs';

/**
 * Records the landing-page product tours from the real Lilka UI.
 *
 *   bun src/infrastructure/repo/scripts/website/tours/record.mjs            # all scenes
 *   bun src/infrastructure/repo/scripts/website/tours/record.mjs agencies   # one scene
 *   bun src/infrastructure/repo/scripts/website/tours/record.mjs --ledger   # only refresh the hero run ledger
 *   LILKA_DEMO_FRESH=1 ...                          # wipe and re-seed the demo instance first
 *
 * Requires the demo instance (src/infrastructure/repo/scripts/website/demo/instance.mjs); it is started here when the
 * demo ports are free and reused when already running. Output: src/client/website/public/assets/tours.
 */
const outputRoot = resolve('src/client/website/public/assets/tours');
const selected = process.argv.slice(2).filter((argument) => !argument.startsWith('-'));
function probeDuration(file) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (probe.status !== 0) throw new Error(`ffprobe failed for ${file}`);
  return Number(Number(probe.stdout.trim()).toFixed(2));
}

const ledgerOnly = process.argv.includes('--ledger') && !selected.length;
const names = selected.length ? selected : ledgerOnly ? [] : Object.keys(scenes);
for (const name of names) {
  if (!scenes[name]) throw new Error(`Unknown scene "${name}". Available: ${Object.keys(scenes).join(', ')}`);
}

const fresh = process.env.LILKA_DEMO_FRESH === '1';
const idsPath = join(resolve(demoDefaults.root), 'demo-ids.json');
let instance = null;
let ids;
if (!fresh && (await isPortOpen(demoDefaults.serverPort)) && (await isPortOpen(demoDefaults.vitePort)) && existsSync(idsPath)) {
  ids = JSON.parse(readFileSync(idsPath, 'utf8'));
  process.stdout.write(`[tours] reusing demo instance on :${demoDefaults.serverPort}/:${demoDefaults.vitePort}\n`);
} else {
  instance = await startDemoInstance({ fresh });
  ids = instance.ids;
}
const baseUrl = `http://localhost:${demoDefaults.vitePort}`;

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

try {
  mkdirSync(outputRoot, { recursive: true });
  if (!selected.length || process.argv.includes('--ledger')) {
    const ledger = await exportRunLedger(instance?.trpc ?? createTrpc(`http://127.0.0.1:${demoDefaults.serverPort}`), ids);
    process.stdout.write(`[tours] ledger: ${ledger.calls.length} tool calls over ${ledger.totalSeconds} s\n`);
  }
  for (const name of names) {
    const scene = scenes[name];
    const work = join(tmpdir(), `lilka-tour-${name}`);
    const stage = await openStage({ baseUrl, storage: scene.storage ?? {} });
    const recorder = new ScreencastRecorder(stage.page, { framesDir: join(work, 'frames') });
    process.stdout.write(`[tours] ${name}: recording\n`);
    try {
      // Paint the entry screen first so the recording never opens on a blank document.
      await stage.goto(scene.entry(ids), { settle: 600 });
      await scene.prepare?.(stage, ids);
      await recorder.start();
      await sleep(scene.hold ?? 900);
      await scene.run(stage, ids);
    } finally {
      await recorder.stop();
      await stage.close();
    }
    const concat = recorder.writeConcatList(join(work, 'frames.txt'));
    const seconds = recorder.durationSeconds;
    process.stdout.write(`[tours] ${name}: ${recorder.frames.length} frames over ${seconds.toFixed(1)} s, encoding\n`);
    const outputs = encodeTour({
      concatList: concat,
      outputBase: join(outputRoot, name),
      duration: seconds,
      posterAt: Math.min(scene.poster ?? 1, seconds - 0.2),
    });
    const metadata = {
      scene: name,
      source: 'real UI screencast',
      generator: 'src/infrastructure/repo/scripts/website/tours/record.mjs',
      recordedAt: new Date().toISOString(),
      durationSeconds: probeDuration(outputs.mp4),
      frames: recorder.frames.length,
      sha256: Object.fromEntries(Object.entries(outputs).map(([kind, file]) => [kind, sha256(file)])),
      bytes: Object.fromEntries(Object.entries(outputs).map(([kind, file]) => [kind, statSync(file).size])),
    };
    writeFileSync(join(outputRoot, `${name}.json`), `${JSON.stringify(metadata, null, 2)}\n`);
    rmSync(work, { recursive: true, force: true });
    process.stdout.write(
      `[tours] ${name}: ${(metadata.bytes.mp4 / 1024 / 1024).toFixed(1)} MiB mp4, ${(metadata.bytes.webm / 1024 / 1024).toFixed(1)} MiB webm\n`,
    );
  }
} finally {
  if (instance) await instance.stop();
}
