import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { EstimateCostUseCase } from '@/server/lilka/models/domain/use-cases/estimate-cost.use-case';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';

describe('EstimateCostUseCase', () => {
  let useCase: EstimateCostUseCase;
  let modelsRepository: Partial<ModelsRepository>;

  beforeEach(() => {
    modelsRepository = {
      findById: mock(),
    };
    useCase = new EstimateCostUseCase(modelsRepository as ModelsRepository);
  });

  it('should throw NotFoundException if model is not found', async () => {
    const id = randomUUID();
    (modelsRepository.findById as any).mockResolvedValue(null);

    expect(useCase.execute(id, 100, 50)).rejects.toThrow(NotFoundException);
    expect(modelsRepository.findById).toHaveBeenCalledWith(id);
  });

  it('should calculate cost correctly if model exists', async () => {
    const id = randomUUID();
    (modelsRepository.findById as any).mockResolvedValue({
      id,
      pricePerMTokensIn: 10,
      pricePerMTokensOut: 20,
      provider: { billingMode: ProviderBillingMode.METERED },
    });

    const cost = await useCase.execute(id, 100000, 50000);
    expect(cost).toEqual({ status: 'calculated', amountUsd: 2 });
  });

  it('should return undefined if price is not set', async () => {
    const id = randomUUID();
    (modelsRepository.findById as any).mockResolvedValue({
      id,
      pricePerMTokensIn: null,
      pricePerMTokensOut: null,
      provider: { billingMode: ProviderBillingMode.METERED },
    });

    const cost = await useCase.execute(id, 100000, 50000);
    expect(cost).toEqual({ status: 'unavailable', amountUsd: null });
  });

  it('returns local without requiring prices', async () => {
    const id = randomUUID();
    (modelsRepository.findById as any).mockResolvedValue({ id, provider: { billingMode: ProviderBillingMode.LOCAL } });
    expect(await useCase.execute(id, 100_000, 50_000)).toEqual({ status: 'local', amountUsd: 0 });
  });

  it('uses the cached-input price when configured', async () => {
    const id = randomUUID();
    (modelsRepository.findById as any).mockResolvedValue({
      id,
      provider: { billingMode: ProviderBillingMode.METERED },
      pricePerMTokensIn: 10,
      pricePerMTokensOut: 20,
      pricePerMTokensCachedIn: 2,
    });
    expect(await useCase.execute(id, 100_000, 50_000, 40_000)).toEqual({ status: 'calculated', amountUsd: 1.68 });
  });
});
