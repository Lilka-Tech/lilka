import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';
import type { ModelDto } from '@/server/modules/lilka/models/inbound/dtos/model.dtos';
import { toModelOption } from './model-option';

export interface ModelOption {
  id: string;
  name: string;
  providerName: string;
  inputModalities: string[];
  outputModalities: string[];
}

export function useModels() {
  const { data: rawModels, isLoading } = trpc.modelRouter.queryModels.useQuery();

  const models: ModelOption[] = useMemo(() => {
    if (!rawModels) return [];
    return (rawModels as ModelDto[]).map(toModelOption);
  }, [rawModels]);

  return { models, isLoading };
}
