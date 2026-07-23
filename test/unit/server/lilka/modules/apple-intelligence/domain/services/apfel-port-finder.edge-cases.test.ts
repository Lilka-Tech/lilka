import { describe, expect, it, mock } from 'bun:test';
import * as net from 'node:net';
import { ApfelPortFinder } from '@/server/lilka/apple-intelligence/domain/services/apfel-port-finder.service';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

function occupyPort(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('ApfelPortFinder - edge cases', () => {
  it('starts scanning from port 8080', async () => {
    const finder = new ApfelPortFinder(mockLogger);
    const port = await finder.findAvailablePort();

    expect(port).toBeGreaterThanOrEqual(8080);
  });

  it('occupies a port and verifies finder skips it', async () => {
    const finder = new ApfelPortFinder(mockLogger);
    const freePort = await finder.findAvailablePort();
    const server = await occupyPort(freePort);

    try {
      const finder2 = new ApfelPortFinder(mockLogger);
      const nextPort = await finder2.findAvailablePort();

      expect(nextPort).toBeGreaterThan(freePort);
      expect(nextPort).toBeLessThanOrEqual(8099);
    } finally {
      await closeServer(server);
    }
  });

  it('occupies multiple ports and returns next available', async () => {
    const finder = new ApfelPortFinder(mockLogger);
    const basePort = await finder.findAvailablePort();
    const servers: net.Server[] = [];

    for (let p = basePort; p <= basePort + 2; p++) {
      servers.push(await occupyPort(p));
    }

    try {
      const finder2 = new ApfelPortFinder(mockLogger);
      const nextPort = await finder2.findAvailablePort();

      expect(nextPort).toBeGreaterThanOrEqual(basePort + 3);
      expect(nextPort).toBeLessThanOrEqual(8099);
    } finally {
      for (const server of servers) {
        await closeServer(server);
      }
    }
  });
});
