import type { AppRouter } from '@/server/shared/trpc/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import type React from 'react';
import { useRef, useState } from 'react';
import { config } from '../config';

export const trpc = createTRPCReact<AppRouter>();

const url = config.trpcUrl;

const createLinks = () => [
  splitLink({
    condition: (op) => op.type === 'subscription',
    true: httpSubscriptionLink({ url }),
    false: httpLink({ url }),
  }),
];

export const trpcClient = createTRPCClient<AppRouter>({
  links: createLinks(),
});

export const TRPCProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClientRef = useRef(new QueryClient());
  if (!queryClientRef.current) {
    queryClientRef.current = new QueryClient();
  }

  const [reactTrpcClient] = useState(() =>
    trpc.createClient({
      links: createLinks(),
    }),
  );

  return (
    <trpc.Provider client={reactTrpcClient} queryClient={queryClientRef.current}>
      <QueryClientProvider client={queryClientRef.current}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
};
