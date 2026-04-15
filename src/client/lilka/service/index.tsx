import type { AppRouter } from '@client/lilka/service/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink, httpSubscriptionLink, splitLink } from '@trpc/client';
import { createTRPCReact } from '@trpc/react-query';
import type React from 'react';
import { useRef, useState } from 'react';
import { config } from '../config';

export const trpc = createTRPCReact<AppRouter>();

const url = config.trpcUrl;

/**
 * Shared link configuration for both the React-query client and the vanilla
 * client. Kept as a factory so each client gets its own link instances —
 * httpSubscriptionLink holds per-operation EventSource state that should not
 * be shared between clients.
 */
const createLinks = () => [
  splitLink({
    condition: (op) => op.type === 'subscription',
    true: httpSubscriptionLink({ url }),
    false: httpLink({ url }),
  }),
];

/**
 * Vanilla tRPC client for use outside React render (inside callbacks,
 * services, effects). Prefer `trpc.<router>.<proc>.useQuery/useMutation/
 * useSubscription` hooks in components; reach for this only when the call
 * site cannot be a hook (imperative callbacks, utility functions).
 */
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
