import { Injectable } from '@nestjs/common';
import type { ModelEntity } from '../../domain/entities/model.entity';

@Injectable()
export class ModelFormatter {
  toModelResponse(entity: ModelEntity) {
    return {
      id: entity.id,
      name: entity.name,
      supportsTools: entity.supportsTools,
      supportsStreaming: entity.supportsStreaming,
      contextWindow: entity.contextWindow ?? null,
      provider: entity.provider ? { id: entity.provider.id, name: entity.provider.name } : null,
      inputModalities: entity.inputModalities ?? null,
      outputModalities: entity.outputModalities ?? null,
      pricePerMTokensIn: entity.pricePerMTokensIn ?? null,
      pricePerMTokensOut: entity.pricePerMTokensOut ?? null,
    };
  }

  toModelListResponse(entities: ModelEntity[]) {
    return entities.map((entity) => this.toModelResponse(entity));
  }
}
