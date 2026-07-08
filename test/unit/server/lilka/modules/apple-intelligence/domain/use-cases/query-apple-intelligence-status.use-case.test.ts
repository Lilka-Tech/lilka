import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { QueryAppleIntelligenceStatusUseCase } from '@/server/lilka/apple-intelligence/domain/use-cases/query-apple-intelligence-status.use-case';

describe('QueryAppleIntelligenceStatusUseCase', () => {
  const mockAvailabilityGuard = { isAvailable: mock(() => Promise.resolve(true)) } as any;
  const mockProcessManager = { getBaseUrl: mock(() => 'http://localhost:8080/v1') } as any;

  beforeEach(() => {
    mockAvailabilityGuard.isAvailable.mockClear();
    mockProcessManager.getBaseUrl.mockClear();
  });

  const withPlatform = async (platform: string, run: () => Promise<void>) => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
    try {
      await run();
    } finally {
      if (original) Object.defineProperty(process, 'platform', original);
    }
  };

  it('reports platform unsupported without checking availability on non-macOS', async () =>
    withPlatform('linux', async () => {
      const useCase = new QueryAppleIntelligenceStatusUseCase(mockAvailabilityGuard, mockProcessManager);
      const result = await useCase.execute();

      expect(result).toEqual({ platformSupported: false, available: false, baseUrl: null });
      expect(mockAvailabilityGuard.isAvailable).not.toHaveBeenCalled();
    }));

  it('reports available with baseUrl when everything checks out on macOS', async () =>
    withPlatform('darwin', async () => {
      mockAvailabilityGuard.isAvailable.mockResolvedValueOnce(true);
      const useCase = new QueryAppleIntelligenceStatusUseCase(mockAvailabilityGuard, mockProcessManager);
      const result = await useCase.execute();

      expect(result).toEqual({ platformSupported: true, available: true, baseUrl: 'http://localhost:8080/v1' });
    }));

  it('reports unavailable without a baseUrl when the guard denies availability', async () =>
    withPlatform('darwin', async () => {
      mockAvailabilityGuard.isAvailable.mockResolvedValueOnce(false);
      const useCase = new QueryAppleIntelligenceStatusUseCase(mockAvailabilityGuard, mockProcessManager);
      const result = await useCase.execute();

      expect(result).toEqual({ platformSupported: true, available: false, baseUrl: null });
      expect(mockProcessManager.getBaseUrl).not.toHaveBeenCalled();
    }));
});
