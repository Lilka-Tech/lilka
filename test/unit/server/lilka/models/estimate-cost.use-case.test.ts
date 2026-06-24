import { describe, expect, it, mock, beforeEach } from 'bun:test';
import { EstimateCostUseCase } from '@/server/lilka/models/domain/use-cases/estimate-cost.use-case';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';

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
    });

    const cost = await useCase.execute(id, 100000, 50000);
    expect(cost).toBe(2);
  });

  it('should return undefined if price is not set', async () => {
    const id = randomUUID();
    (modelsRepository.findById as any).mockResolvedValue({
      id,
      pricePerMTokensIn: null,
      pricePerMTokensOut: null,
    });

    const cost = await useCase.execute(id, 100000, 50000);
    expect(cost).toBeUndefined();
  });
});
