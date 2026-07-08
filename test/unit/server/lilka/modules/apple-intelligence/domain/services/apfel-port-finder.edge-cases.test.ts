import { describe, expect, it, mock, spyOn, afterEach } from 'bun:test';
import * as net from 'node:net';
import { ApfelPortFinder } from '@/server/lilka/apple-intelligence/domain/services/apfel-port-finder.service';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelPortFinder - edge cases', () => {
  it('starts scanning from port 8080', async () => {
    const finder = new ApfelPortFinder(mockLogger);
    const port = await finder.findAvailablePort();

    // The returned port should be at minimum 8080
    expect(port).toBeGreaterThanOrEqual(8080);
  });

  it('occupies a port and verifies finder skips it', async () => {
    // Occupy port 8080
    const server = net.createServer();
    await new Promise<void>((resolve) => {
      server.listen(8080, '127.0.0.1', () => resolve());
    });

    try {
      const finder = new ApfelPortFinder(mockLogger);
      const port = await finder.findAvailablePort();

      // Should have skipped 8080 and returned a higher port
      expect(port).toBeGreaterThan(8080);
      expect(port).toBeLessThanOrEqual(8099);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('occupies multiple ports and returns next available', async () => {
    const servers: net.Server[] = [];

    // Occupy 8080, 8081, 8082
    for (let p = 8080; p <= 8082; p++) {
      const server = net.createServer();
      await new Promise<void>((resolve) => {
        server.listen(p, '127.0.0.1', () => resolve());
      });
      servers.push(server);
    }

    try {
      const finder = new ApfelPortFinder(mockLogger);
      const port = await finder.findAvailablePort();

      expect(port).toBeGreaterThanOrEqual(8083);
      expect(port).toBeLessThanOrEqual(8099);
    } finally {
      for (const server of servers) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
});
