import { describe, expect, test } from 'bun:test';
import { isPortOpen, isServerReady } from '../../scripts/wait-for-dev-server';

describe('wait-for-dev-server', () => {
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
});
