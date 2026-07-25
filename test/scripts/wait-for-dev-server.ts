import { connect } from 'node:net';

const host = process.env.LILKA_DEV_SERVER_HOST ?? '127.0.0.1';
const timeoutMs = Number(process.env.LILKA_DEV_SERVER_TIMEOUT_MS ?? 120_000);
const pollIntervalMs = 250;
const connectTimeoutMs = 1_000;
const httpTimeoutMs = 2_000;

function devServerPort(): number {
  return Number(process.env.LILKA_DEV_SERVER_PORT ?? 3000);
}

export async function isPortOpen(targetHost: string, targetPort: number, timeout = connectTimeoutMs): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: targetHost, port: targetPort }, () => {
      socket.destroy();
      resolve(true);
    });

    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });

    socket.setTimeout(timeout, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

export async function isServerReady(): Promise<boolean> {
  const port = devServerPort();
  if (!(await isPortOpen(host, port))) {
    return false;
  }

  try {
    const response = await fetch(`http://${host}:${port}/trpc`, {
      method: 'GET',
      signal: AbortSignal.timeout(httpTimeoutMs),
    });
    return response.status >= 100;
  } catch {
    return false;
  }
}

async function waitForDevServer(): Promise<void> {
  const port = devServerPort();
  const deadline = Date.now() + timeoutMs;
  const startedAt = Date.now();
  let lastProgressAt = startedAt;

  process.stdout.write(`[wait-for-dev-server] waiting for http://${host}:${port}\n`);

  while (Date.now() < deadline) {
    if (await isServerReady()) {
      const elapsedMs = Date.now() - startedAt;
      process.stdout.write(`[wait-for-dev-server] ready at http://${host}:${port} (${elapsedMs}ms)\n`);
      return;
    }

    const now = Date.now();
    if (now - lastProgressAt >= 10_000) {
      const elapsedSec = Math.round((now - startedAt) / 1000);
      process.stdout.write(`[wait-for-dev-server] still waiting for http://${host}:${port} (${elapsedSec}s)\n`);
      lastProgressAt = now;
    }

    await Bun.sleep(pollIntervalMs);
  }

  console.error(`[wait-for-dev-server] timed out after ${timeoutMs}ms waiting for http://${host}:${port}`);
  process.exit(1);
}

if (import.meta.main) {
  await waitForDevServer();
}
