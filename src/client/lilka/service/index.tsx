import type { AppRouter as ApiRouter } from '@/client/lilka/trpc/api';
import type { AppRouter } from '@/client/lilka/trpc/server';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import type React from 'react';
import { createContext, useState } from 'react';
import { config } from '../config';

// --- Token getter for API auth (set by AuthProvider) ---
let _getAccessToken: (() => Promise<string | null>) | null = null;

const PUBLIC_API_AUTH_OPERATIONS = new Set([
  'authRouter.signInWithGoogle',
  'authRouter.refreshSession',
  'authRouter.signOut',
]);

export function setApiTokenGetter(getter: () => Promise<string | null>) {
  _getAccessToken = getter;
}

// --- Local tRPC (lilka server, port 3000) ---
const localTrpcContext = createContext<any>(null);
const apiTrpcContext = createContext<any>(null);

const localTrpc = createTRPCReact<AppRouter>({ context: localTrpcContext });
export const trpc = localTrpc;
const LocalTrpcProvider = localTrpc.Provider;

const createLocalLinks = () => [
  splitLink({
    condition: (op) => op.type === 'subscription',
    true: httpSubscriptionLink({ url: config.trpcUrl }),
    false: httpLink({ url: config.trpcUrl }),
  }),
];

export const trpcClient = createTRPCClient<AppRouter>({
  links: createLocalLinks(),
});

// --- API tRPC (remote API server, port 3001) ---
export const apiTrpc = createTRPCReact<ApiRouter>({ context: apiTrpcContext });

const createApiLinks = () => [
  httpLink({
    url: config.apiUrl,
    async headers({ op }) {
      if (PUBLIC_API_AUTH_OPERATIONS.has(op.path)) {
        return {};
      }
      const token = await _getAccessToken?.();
      let tenantId: string | null = null;
      try { tenantId = localStorage.getItem('lilka:active-tenant-id'); } catch { /* server/test */ }
      return { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(tenantId ? { 'x-lilka-tenant-id': tenantId } : {}) };
    },
  }),
];

export const apiTrpcClient = createTRPCClient<ApiRouter>({
  links: createApiLinks(),
});

// --- Providers ---
const createQueryClient = () =>
  new QueryClient({
    mutationCache: new MutationCache({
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

export const TRPCProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queryClient] = useState(createQueryClient);

  const [reactTrpcClient] = useState(() =>
    localTrpc.createClient({ links: createLocalLinks() }),
  );

  const [reactApiTrpcClient] = useState(() =>
    apiTrpc.createClient({ links: createApiLinks() }),
  );

  return (
    <LocalTrpcProvider client={reactTrpcClient} queryClient={queryClient}>
      <apiTrpc.Provider client={reactApiTrpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </apiTrpc.Provider>
    </LocalTrpcProvider>
  );
};
