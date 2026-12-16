import { describe, expect, test } from 'bun:test';
import { isApiReady, isDevStackReady, isPortOpen, isServerReady } from '../../../src/infrastructure/tooling/wait-for-dev-server';

describe('wait-for-dev-server', () => {
  test('waits for canonical bootstrap even when tRPC already responds', async () => {
    let complete = false;
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (request) => {
        if (new URL(request.url).pathname === '/health') return Response.json({ product: 'lilka', database: complete ? 'ready' : 'starting' });
        return Response.json({ result: { data: [] } });
      },
    });
    const previousPort = process.env.LILKA_DEV_SERVER_PORT;
    process.env.LILKA_DEV_SERVER_PORT = String(server.port);
    try {
      await expect(isServerReady()).resolves.toBe(false);
      complete = true;
      await expect(isServerReady()).resolves.toBe(true);
    } finally {
      if (previousPort === undefined) delete process.env.LILKA_DEV_SERVER_PORT;
      else process.env.LILKA_DEV_SERVER_PORT = previousPort;
      server.stop(true);
    }
  });
  test('isPortOpen returns false when nothing is listening', async () => {
    await expect(isPortOpen('127.0.0.1', 39_999)).resolves.toBe(false);
  });

  test('isServerReady returns false when the dev port is closed', async () => {
    const previousPort = process.env.LILKA_DEV_SERVER_PORT;
    process.env.LILKA_DEV_SERVER_PORT = '39999';

    try {
      await expect(isServerReady()).resolves.toBe(false);
    } finally {
      if (previousPort === undefined) {
        delete process.env.LILKA_DEV_SERVER_PORT;
      } else {
        process.env.LILKA_DEV_SERVER_PORT = previousPort;
      }
    }
  });

  test('isApiReady returns false when the API port is closed', async () => {
    const previousPort = process.env.LILKA_DEV_API_PORT;
    process.env.LILKA_DEV_API_PORT = '39998';

    try {
      await expect(isApiReady()).resolves.toBe(false);
    } finally {
      if (previousPort === undefined) {
        delete process.env.LILKA_DEV_API_PORT;
      } else {
        process.env.LILKA_DEV_API_PORT = previousPort;
      }
    }
  });

  test('isDevStackReady returns false when only the lilka port is configured closed', async () => {
    const previousServerPort = process.env.LILKA_DEV_SERVER_PORT;
    const previousApiPort = process.env.LILKA_DEV_API_PORT;
    process.env.LILKA_DEV_SERVER_PORT = '39997';
    process.env.LILKA_DEV_API_PORT = '39996';

    try {
      await expect(isDevStackReady()).resolves.toBe(false);
    } finally {
      if (previousServerPort === undefined) {
        delete process.env.LILKA_DEV_SERVER_PORT;
      } else {
        process.env.LILKA_DEV_SERVER_PORT = previousServerPort;
      }

      if (previousApiPort === undefined) {
        delete process.env.LILKA_DEV_API_PORT;
      } else {
        process.env.LILKA_DEV_API_PORT = previousApiPort;
      }
    }
  });
});
