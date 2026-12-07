import { connect as netConnect } from 'node:net';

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
