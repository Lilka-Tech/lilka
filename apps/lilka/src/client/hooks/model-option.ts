import type { ModelDto } from '@/server/modules/models/inbound/dtos/model.dtos';
import type { ModelOption } from './useModels';

interface ModelWithProvider extends Pick<ModelDto, 'provider'> {
  id: string;
  name: string;
}

export function toModelOption(model: ModelWithProvider): ModelOption {
  return {
    id: model.id,
    name: model.name,
    providerName: model.provider?.name ?? 'unknown',
  };
}
