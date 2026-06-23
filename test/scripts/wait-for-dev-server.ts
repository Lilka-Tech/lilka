const host = process.env.LILKA_DEV_SERVER_HOST ?? '127.0.0.1';
const port = Number(process.env.LILKA_DEV_SERVER_PORT ?? process.env.PORT ?? 3000);
const timeoutMs = Number(process.env.LILKA_DEV_SERVER_TIMEOUT_MS ?? 120_000);
const pollIntervalMs = 250;

async function isServerReady(): Promise<boolean> {
  try {
    const response = await fetch(`http://${host}:${port}/trpc`, {
      method: 'GET',
      signal: AbortSignal.timeout(1_000),
    });
    return response.status > 0;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return false;
    }
    return false;
  }
}

async function waitForDevServer(): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  process.stdout.write(`[wait-for-dev-server] waiting for http://${host}:${port}\n`);

  while (Date.now() < deadline) {
    if (await isServerReady()) {
      process.stdout.write(`[wait-for-dev-server] ready at http://${host}:${port}\n`);
      return;
    }
    await Bun.sleep(pollIntervalMs);
  }

  console.error(`[wait-for-dev-server] timed out after ${timeoutMs}ms waiting for http://${host}:${port}`);
  process.exit(1);
}

await waitForDevServer();
