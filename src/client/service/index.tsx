import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { httpBatchLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import type React from 'react';
import { useRef, useState } from 'react';
import { config } from '../config';
import type { AppRouter } from './server';

export const trpc = createTRPCReact<AppRouter>();

const url = config.trpcUrl;

export const TRPCProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClientRef = useRef(new QueryClient());
  if (!queryClientRef.current) {
    queryClientRef.current = new QueryClient();
  }

  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        splitLink({
          condition: (op) => op.type === 'subscription',
          true: httpSubscriptionLink({ url }),
          false: httpBatchLink({ url }),
        }),
      ],
    }),
  );

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClientRef.current}>
      <QueryClientProvider client={queryClientRef.current}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
};
