import type { ModelEntity } from '../../../../models/domain/entities/model.entity';
import type { ChunkHandler, StreamYield } from './chunk-handler.type';

export class FinishHandler implements ChunkHandler {
  constructor(private readonly model: ModelEntity) {}

  *handle(chunk: any): Generator<StreamYield> {
    if (chunk.type === 'finish' && chunk.usage) {
      const promptTokens = chunk.usage.promptTokens ?? 0;
      const completionTokens = chunk.usage.completionTokens ?? 0;
      const totalTokens = chunk.usage.totalTokens ?? (promptTokens + completionTokens);

      const inputPrice = this.model.inputPricePerToken ? Number(this.model.inputPricePerToken) : 0;
      const outputPrice = this.model.outputPricePerToken ? Number(this.model.outputPricePerToken) : 0;

      const inputCost = (promptTokens / 1_000_000) * inputPrice;
      const outputCost = (completionTokens / 1_000_000) * outputPrice;
      const totalCost = inputCost + outputCost;

      yield {
        type: 'usage',
        promptTokens,
        completionTokens,
        totalTokens,
        totalCost,
      } as any;
    }
  }
}
