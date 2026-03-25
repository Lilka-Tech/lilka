import { useMemo } from 'react';
import { trpc } from '../service';

export interface ModelOption {
  id: string;
  name: string;
  providerName: string;
}

export function useModels() {
  const { data: rawModels, isLoading } = trpc.modelRouter.queryModels.useQuery();

  const models: ModelOption[] = useMemo(() => {
    if (!rawModels) return [];
    return rawModels.map((m) => ({
      id: m.id as string,
      name: m.name as string,
      providerName: ((m.provider as any)?.name as string) || 'unknown',
    }));
  }, [rawModels]);

  return { models, isLoading };
}
