import type { ApiRouter } from '@/client/lilka/trpc/api';
import type { AppRouter } from '@/client/lilka/trpc/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import type React from 'react';
import { useState } from 'react';
import { config } from '../config';

// --- Local tRPC (lilka server, port 3000) ---
export const trpc = createTRPCReact<AppRouter>();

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

// --- API tRPC (marketplace/cloud server, port 3001) ---
export const apiTrpc = createTRPCReact<ApiRouter>();

const createApiLinks = () => [httpLink({ url: config.apiUrl })];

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
      },
    },
  });

export const TRPCProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queryClient] = useState(createQueryClient);

  const [reactTrpcClient] = useState(() =>
    trpc.createClient({ links: createLocalLinks() }),
  );

  const [reactApiTrpcClient] = useState(() =>
    apiTrpc.createClient({ links: createApiLinks() }),
  );

  return (
    <trpc.Provider client={reactTrpcClient} queryClient={queryClient}>
      <apiTrpc.Provider client={reactApiTrpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </apiTrpc.Provider>
    </trpc.Provider>
  );
};
