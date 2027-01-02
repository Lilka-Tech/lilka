import { MutationCache, QueryClient } from '@tanstack/react-query';

const TOOL_CATALOG_MUTATIONS = new Set([
  'saveTool', 'savePack', 'setSecret', 'removeSecret', 'bindMcp', 'approve',
  'setEnabled', 'applyRevocations', 'remove', 'removePack',
]);
const HARNESS_CATALOG_MUTATIONS = new Set(['reconcile', 'setSharing', 'ensureSharingFromDisk']);

const TRANSIENT_TRANSPORT_PATTERNS = [
  'unexpected end of json',
  'failed to fetch',
  'networkerror',
  'load failed',
  'econnrefused',
  'socket hang up',
  'transport_closed',
];

function isTransientTransportError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (TRANSIENT_TRANSPORT_PATTERNS.some((pattern) => message.includes(pattern))) return true;
  const httpStatus = (error as { data?: { httpStatus?: number } } | null)?.data?.httpStatus;
  return httpStatus === 502 || httpStatus === 503 || httpStatus === 504;
}

export function createQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: async (_data, _variables, _context, mutation) => {
        const path = mutation.options.mutationKey?.[0];
        if (!Array.isArray(path)) return;
        const [router, operation] = path;
        if (router === 'customToolRouter' && TOOL_CATALOG_MUTATIONS.has(operation)) {
          await queryClient.invalidateQueries({ queryKey: [['toolRouter', 'queryCapabilityCatalog']] });
        } else if (router === 'harnessRouter' && HARNESS_CATALOG_MUTATIONS.has(operation)) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: [['toolRouter', 'queryCapabilityCatalog']] }),
            queryClient.invalidateQueries({ queryKey: [['projectRouter', 'queryProjectById']] }),
            queryClient.invalidateQueries({ queryKey: [['conversationRouter', 'queryConversations']] }),
            queryClient.invalidateQueries({ queryKey: [['taskRouter', 'queryTasks']] }),
            queryClient.invalidateQueries({ queryKey: [['lineRouter', 'queryLinesByIds']] }),
            queryClient.invalidateQueries({ queryKey: [['lineRouter', 'queryLinesByProject']] }),
            queryClient.invalidateQueries({ queryKey: [['agentRouter', 'queryAgentsByIds']] }),
            queryClient.invalidateQueries({ queryKey: [['agentRouter', 'queryAgentsByProject']] }),
            queryClient.invalidateQueries({ queryKey: [['harnessRouter', 'status']] }),
          ]);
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
        retry: (failureCount, error) => (isTransientTransportError(error) ? failureCount < 4 : failureCount < 1),
        retryDelay: (attempt) => Math.min(800 * 2 ** attempt, 4_000),
        staleTime: 30_000,
      },
    },
  });
  return queryClient;
}
