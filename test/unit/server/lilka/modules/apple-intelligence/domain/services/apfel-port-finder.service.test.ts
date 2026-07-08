import { describe, expect, it, mock } from 'bun:test';
import { ApfelPortFinder } from '@/server/lilka/apple-intelligence/domain/services/apfel-port-finder.service';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelPortFinder', () => {
  it('returns a port number in the valid range', async () => {
    const finder = new ApfelPortFinder(mockLogger);
    const port = await finder.findAvailablePort();
    expect(port).toBeGreaterThanOrEqual(8080);
    expect(port).toBeLessThanOrEqual(8099);
  });
});
