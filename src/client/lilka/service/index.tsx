import type { AppRouter as ApiRouter } from '@/client/lilka/trpc/api';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import type { AnyRouter } from '@trpc/server';
import type React from 'react';
import { createContext, useState } from 'react';
import { config } from '../config';

// --- Token getter for API auth (set by AuthProvider) ---
let _getAccessToken: (() => Promise<string | null>) | null = null;

export function setApiTokenGetter(getter: () => Promise<string | null>) {
  _getAccessToken = getter;
}

// --- Local tRPC (lilka server, port 3000) ---
type LocalRouter = AnyRouter;

const localTrpcContext = createContext<any>(null);
const apiTrpcContext = createContext<any>(null);

const localTrpc = createTRPCReact<LocalRouter>({ context: localTrpcContext }) as any;
export const trpc = localTrpc;
const LocalTrpcProvider = localTrpc.Provider;

const createLocalLinks = () => [
  splitLink({
    condition: (op) => op.type === 'subscription',
    true: httpSubscriptionLink({ url: config.trpcUrl }),
    false: httpLink({ url: config.trpcUrl }),
  }),
];

export const trpcClient = createTRPCClient<LocalRouter>({
  links: createLocalLinks(),
}) as any;

// --- API tRPC (remote API server, port 3001) ---
export const apiTrpc = createTRPCReact<ApiRouter>({ context: apiTrpcContext });

const createApiLinks = () => [
  httpLink({
    url: config.apiUrl,
    async headers() {
      const token = await _getAccessToken?.();
      return token ? { authorization: `Bearer ${token}` } : {};
    },
  }),
];

export const apiTrpcClient = createTRPCClient<ApiRouter>({
  links: createApiLinks(),
});

// --- Providers ---
const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry: false,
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
