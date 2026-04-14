import type { ModelDto } from '@/server/lilka/models/domain/dtos/model.dto';
import type { ModelOption } from './useModels';

interface ModelWithProvider
  extends Pick<ModelDto, 'provider' | 'inputModalities' | 'outputModalities'> {
  id: string;
  name: string;
}

export function toModelOption(model: ModelWithProvider): ModelOption {
  return {
    id: model.id,
    name: model.name,
    providerName: model.provider?.name ?? 'unknown',
    inputModalities: model.inputModalities ?? [],
    outputModalities: model.outputModalities ?? [],
  };
}
