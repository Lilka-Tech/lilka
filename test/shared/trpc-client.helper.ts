import { createTRPCClient, httpLink } from '@trpc/client';
import type { AppRouter } from '@/middleware/trpc/server';

export function createTestTrpcClient(baseUrl: string) {
  return createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
      }),
    ],
  });
}
