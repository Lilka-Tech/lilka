import { MutationCache, QueryClient } from '@tanstack/react-query';

const TOOL_CATALOG_MUTATIONS = new Set([
  'saveTool', 'savePack', 'setSecret', 'removeSecret', 'bindMcp', 'approve',
  'setEnabled', 'applyRevocations', 'remove', 'removePack',
]);
const HARNESS_CATALOG_MUTATIONS = new Set(['migrateV4', 'reconcile', 'decideTrust']);

export function createQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: async (_data, _variables, _context, mutation) => {
        const path = mutation.options.mutationKey?.[0];
        if (!Array.isArray(path)) return;
        const [router, operation] = path;
        if ((router === 'customToolRouter' && TOOL_CATALOG_MUTATIONS.has(operation)) ||
          (router === 'harnessRouter' && HARNESS_CATALOG_MUTATIONS.has(operation))) {
          await queryClient.invalidateQueries({ queryKey: [['toolRouter', 'queryCapabilityCatalog']] });
        }
      },
      onError: (error) => {
        console.error('[tRPC Mutation Error]', error.message);
      },
    }),
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        retry: 1,
        staleTime: 30_000,
      },
    },
  });
  return queryClient;
}
