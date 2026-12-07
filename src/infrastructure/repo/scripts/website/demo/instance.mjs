import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isPortOpen, sleep, waitForPort } from './ports.mjs';
import { seedDemo } from './seed.mjs';
import { createTrpc } from './trpc.mjs';

/**
 * An isolated Lilka instance for website recordings: its own data directory, SQLite
 * database, server port and Vite port. It never touches ~/.lilka.
 */
export const demoDefaults = {
  root: process.env.LILKA_DEMO_ROOT ?? '/tmp/lilka-demo',
  serverPort: Number(process.env.LILKA_DEMO_SERVER_PORT ?? 3100),
  vitePort: Number(process.env.LILKA_DEMO_VITE_PORT ?? 5180),
  cdpPort: Number(process.env.LILKA_DEMO_CDP_PORT ?? 9333),
};

function detached(command, args, { env, logPath }) {
  const log = openSync(logPath, 'a');
  const child = spawn(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdio: ['ignore', log, log],
    detached: true,
  });
  child.unref();
  return child;
}

function killTree(child) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

export async function startDemoInstance(options = {}) {
  const config = { ...demoDefaults, ...options };
  const root = resolve(config.root);
  const idsPath = join(root, 'demo-ids.json');
  const fresh = options.fresh ?? !existsSync(idsPath);
  if (fresh) rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });

  if (await isPortOpen(config.serverPort)) throw new Error(`Port ${config.serverPort} is busy; stop the previous demo server first`);
  if (await isPortOpen(config.vitePort)) throw new Error(`Port ${config.vitePort} is busy; stop the previous demo Vite server first`);

  const envFile = resolve('src/infrastructure/deploy/env/.env');
  const server = detached('bun', [...(existsSync(envFile) ? [`--env-file=${envFile}`] : []), 'run', 'src/server/lilka/main.ts'], {
    env: {
      LILKA_COMPACT_LOGS: 'true',
      LILKA_DATA_DIR: root,
      LILKA_DATABASE_PATH: join(root, 'lilka.db'),
      PORT: String(config.serverPort),
    },
    logPath: join(root, 'server.log'),
  });
  const vite = detached('bunx', ['vite', '--config', 'src/client/lilka/vite.config.ts', '--logLevel', 'warn'], {
    env: { LILKA_SERVER_PORT: String(config.serverPort), LILKA_VITE_PORT: String(config.vitePort) },
    logPath: join(root, 'vite.log'),
  });

  const stop = async () => {
    killTree(vite);
    killTree(server);
    await sleep(500);
  };

  try {
    await waitForPort(config.serverPort, 180_000);
    await waitForPort(config.vitePort, 120_000);
    const trpc = createTrpc(`http://127.0.0.1:${config.serverPort}`);
    // The server accepts connections before Nest finished bootstrapping; wait for a real answer.
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      try {
        await trpc.query('projectRouter.queryProjects');
        break;
      } catch {
        await sleep(1_000);
      }
    }
    let ids;
    if (fresh) {
      ids = await seedDemo({ trpc, root, log: (line) => process.stdout.write(`[demo] ${line}\n`) });
      writeFileSync(idsPath, `${JSON.stringify(ids, null, 2)}\n`);
    } else {
      ids = JSON.parse(readFileSync(idsPath, 'utf8'));
    }
    return { ...config, root, ids, trpc, stop, viteUrl: `http://localhost:${config.vitePort}` };
  } catch (error) {
    await stop();
    throw error;
  }
}

// CLI: `bun src/infrastructure/repo/scripts/website/demo/instance.mjs [--fresh]` keeps the instance up until Ctrl-C.
if (import.meta.main) {
  const instance = await startDemoInstance({ fresh: process.argv.includes('--fresh') || process.env.LILKA_DEMO_FRESH === '1' });
  process.stdout.write(`[demo] ready: ${instance.viteUrl}/projects/${instance.ids.projectId}/work (API :${instance.serverPort}, data ${instance.root})\n`);
  process.stdout.write('[demo] press Ctrl-C to stop\n');
  const shutdown = async () => {
    await instance.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await new Promise(() => {});
}
