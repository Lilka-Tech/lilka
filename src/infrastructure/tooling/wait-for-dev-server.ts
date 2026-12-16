import { connect } from 'node:net';

const host = process.env.LILKA_DEV_SERVER_HOST ?? '127.0.0.1';
const timeoutMs = Number(process.env.LILKA_DEV_SERVER_TIMEOUT_MS ?? 120_000);
const pollIntervalMs = 250;
const connectTimeoutMs = 1_000;
const httpTimeoutMs = 2_000;

/** Lilka core server probe — must match a stable local tRPC query. */
const LILKA_TRPC_PROBE_PATH = '/trpc/providerRouter.queryProviders?batch=1&input=%7B%220%22%3A%7B%22json%22%3Anull%7D%7D';

function devServerPort(): number {
  return Number(process.env.LILKA_DEV_SERVER_PORT ?? 3000);
}

function devApiPort(): number {
  return Number(process.env.LILKA_DEV_API_PORT ?? 3001);
}

function waitForApi(): boolean {
  return process.env.LILKA_DEV_WAIT_FOR_API !== 'false';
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

async function isTrpcProbeReady(port: number, probePath: string): Promise<boolean> {
  if (!(await isPortOpen(host, port))) {
    return false;
  }

  try {
    const response = await fetch(`http://${host}:${port}${probePath}`, {
      method: 'GET',
      signal: AbortSignal.timeout(httpTimeoutMs),
    });
    if (!response.ok) {
      return false;
    }

    const body = await response.text();
    return body.includes('"result"') && body.includes('"data"');
  } catch {
    return false;
  }
}

export async function isServerReady(): Promise<boolean> {
  try {
    const response = await fetch(`http://${host}:${devServerPort()}/health`, { signal: AbortSignal.timeout(httpTimeoutMs) });
    if (!response.ok) return false;
    const health = (await response.json()) as { product?: string; database?: string };
    if (health.product !== 'lilka' || health.database !== 'ready') return false;
  } catch {
    return false;
  }
  return isTrpcProbeReady(devServerPort(), LILKA_TRPC_PROBE_PATH);
}

export async function isApiReady(): Promise<boolean> {
  try {
    const response = await fetch(`http://${host}:${devApiPort()}/health`, { signal: AbortSignal.timeout(httpTimeoutMs) });
    if (!response.ok) return false;
    const health = (await response.json()) as { status?: string; service?: string };
    return health.status === 'ok' && health.service === 'lilka-api';
  } catch {
    return false;
  }
}

export async function isDevStackReady(): Promise<boolean> {
  const lilkaReady = await isServerReady();
  if (!lilkaReady) {
    return false;
  }

  if (!waitForApi()) {
    return true;
  }

  return isApiReady();
}

async function waitForTarget(label: string, port: number, isReady: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const startedAt = Date.now();
  let lastProgressAt = startedAt;

  process.stdout.write(`[wait-for-dev-server] waiting for ${label} at http://${host}:${port}\n`);

  while (Date.now() < deadline) {
    if (await isReady()) {
      const elapsedMs = Date.now() - startedAt;
      process.stdout.write(`[wait-for-dev-server] ${label} ready at http://${host}:${port} (${elapsedMs}ms)\n`);
      return;
    }

    const now = Date.now();
    if (now - lastProgressAt >= 10_000) {
      const elapsedSec = Math.round((now - startedAt) / 1000);
      process.stdout.write(`[wait-for-dev-server] still waiting for ${label} at http://${host}:${port} (${elapsedSec}s)\n`);
      lastProgressAt = now;
    }

    await Bun.sleep(pollIntervalMs);
  }

  console.error(`[wait-for-dev-server] timed out after ${timeoutMs}ms waiting for ${label} at http://${host}:${port}`);
  console.error(`[wait-for-dev-server] check for another process on the port: lsof -iTCP:${port} -sTCP:LISTEN`);
  process.exit(1);
}

async function waitForDevServer(): Promise<void> {
  await waitForTarget('lilka server', devServerPort(), isServerReady);

  if (waitForApi()) {
    await waitForTarget('remote API', devApiPort(), isApiReady);
  }
}

if (process.argv[1]?.endsWith('wait-for-dev-server.ts')) {
  void waitForDevServer();
}
