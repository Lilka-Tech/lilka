import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { ApfelAvailabilityService } from '@/server/lilka/apple-intelligence/domain/services/apfel-availability.service';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelAvailabilityService - platform variations', () => {
  const mockInstaller = { ensureInstalled: mock(() => Promise.resolve({ installed: true })) } as any;
  const mockProcessManager = { start: mock(() => Promise.resolve(true)) } as any;

  beforeEach(() => {
    mockInstaller.ensureInstalled.mockClear();
    mockProcessManager.start.mockClear();
    mockInstaller.ensureInstalled.mockResolvedValue({ installed: true });
    mockProcessManager.start.mockResolvedValue(true);
  });

  function withPlatform(platform: string, fn: () => Promise<void>): () => Promise<void> {
    return async () => {
      const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
      Object.defineProperty(process, 'platform', { value: platform, configurable: true });
      try {
        await fn();
      } finally {
        if (originalPlatform) {
          Object.defineProperty(process, 'platform', originalPlatform);
        }
      }
    };
  }

  it(
    'returns false on Windows',
    withPlatform('win32', async () => {
      const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
      expect(await guard.isAvailable()).toBe(false);
      expect(mockInstaller.ensureInstalled).not.toHaveBeenCalled();
    }),
  );

  it(
    'returns false on Linux',
    withPlatform('linux', async () => {
      const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
      expect(await guard.isAvailable()).toBe(false);
    }),
  );

  it(
    'returns false on FreeBSD',
    withPlatform('freebsd', async () => {
      const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
      expect(await guard.isAvailable()).toBe(false);
    }),
  );

  it(
    'proceeds with installer on darwin',
    withPlatform('darwin', async () => {
      const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
      await guard.isAvailable();
      expect(mockInstaller.ensureInstalled).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'calls processManager.start only after successful install on darwin',
    withPlatform('darwin', async () => {
      const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
      await guard.isAvailable();
      expect(mockProcessManager.start).toHaveBeenCalledTimes(1);
    }),
  );

  it(
    'does not call processManager.start when install fails on darwin',
    withPlatform('darwin', async () => {
      mockInstaller.ensureInstalled.mockResolvedValue({ installed: false, error: 'permission denied' });
      const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
      const result = await guard.isAvailable();
      expect(result).toBe(false);
      expect(mockProcessManager.start).not.toHaveBeenCalled();
    }),
  );
});
