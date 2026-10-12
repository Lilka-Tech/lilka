import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';

/** Project-scoped secret names from the local vault (Harness → Secrets). */
export function useProjectSecretNames(projectId: string | null | undefined): string[] {
  const query = trpc.localSecretRouter.listUserProjectSecrets.useQuery(
    { projectId: projectId ?? '' },
    { enabled: Boolean(projectId), staleTime: 15_000 },
  );
  return useMemo(() => (query.data ?? []).map((row) => row.name), [query.data]);
}
