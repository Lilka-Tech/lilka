import { Injectable, NotFoundException } from '@nestjs/common';
import { type LanguageModelCostResult, LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { UUID } from '@/server/shared/types/uuid';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class EstimateCostUseCase {
  constructor(private readonly modelsRepository: ModelsRepository) {}

  async execute(modelId: UUID, inputTokens: number, outputTokens: number, cachedInputTokens = 0): Promise<LanguageModelCostResult> {
    const model = await this.modelsRepository.findById(modelId);
    if (!model) {
      throw new NotFoundException(`Model with id ${modelId} not found`);
    }

    return LanguageModelUsageHelper.calculateCost({
      billingMode: model.provider?.billingMode,
      inputTokens,
      outputTokens,
      cachedInputTokens,
      pricePerMTokensIn: model.pricePerMTokensIn,
      pricePerMTokensOut: model.pricePerMTokensOut,
      pricePerMTokensCachedIn: model.pricePerMTokensCachedIn,
    });
  }
}
