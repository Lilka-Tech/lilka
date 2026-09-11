import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { ApfelAvailabilityService } from '@/server/lilka/apple-intelligence/domain/services/apfel-availability.service';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelAvailabilityService', () => {
  const mockInstaller = { ensureInstalled: mock(() => Promise.resolve({ installed: true })) } as any;
  const mockProcessManager = { start: mock(() => Promise.resolve(true)) } as any;

  beforeEach(() => {
    mockInstaller.ensureInstalled.mockClear();
    mockProcessManager.start.mockClear();
  });

  it('returns false on non-macOS platforms', async () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });

    const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
    const result = await guard.isAvailable();

    expect(result).toBe(false);
    expect(mockInstaller.ensureInstalled).not.toHaveBeenCalled();

    if (originalPlatform) {
      Object.defineProperty(process, 'platform', originalPlatform);
    }
  });

  it('returns false when installation fails', async () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    mockInstaller.ensureInstalled.mockResolvedValueOnce({ installed: false, error: 'brew not found' });

    const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
    const result = await guard.isAvailable();

    expect(result).toBe(false);
    expect(mockProcessManager.start).not.toHaveBeenCalled();

    if (originalPlatform) {
      Object.defineProperty(process, 'platform', originalPlatform);
    }
  });

  it('returns false when process manager fails to start', async () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    mockInstaller.ensureInstalled.mockResolvedValueOnce({ installed: true });
    mockProcessManager.start.mockResolvedValueOnce(false);

    const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
    const result = await guard.isAvailable();

    expect(result).toBe(false);

    if (originalPlatform) {
      Object.defineProperty(process, 'platform', originalPlatform);
    }
  });

  it('returns true on macOS when all checks pass', async () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
    mockInstaller.ensureInstalled.mockResolvedValueOnce({ installed: true });
    mockProcessManager.start.mockResolvedValueOnce(true);

    const guard = new ApfelAvailabilityService(mockLogger, mockInstaller, mockProcessManager);
    const result = await guard.isAvailable();

    expect(result).toBe(true);

    if (originalPlatform) {
      Object.defineProperty(process, 'platform', originalPlatform);
    }
  });
});
