import { Injectable, NotFoundException } from '@nestjs/common';
import { ModelsRepository } from '../repositories/models.repository';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { UUID } from '@/server/shared/types/uuid';

@Injectable()
export class EstimateCostUseCase {
  constructor(private readonly modelsRepository: ModelsRepository) {}

  async execute(modelId: UUID, inputTokens: number, outputTokens: number): Promise<number | undefined> {
    const model = await this.modelsRepository.findById(modelId);
    if (!model) {
      throw new NotFoundException(`Model with id ${modelId} not found`);
    }

    return LanguageModelUsageHelper.calculateCost({
      inputTokens,
      outputTokens,
      pricePerMTokensIn: model.pricePerMTokensIn,
      pricePerMTokensOut: model.pricePerMTokensOut,
    });
  }
}

