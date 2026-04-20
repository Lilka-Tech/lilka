import { createTRPCClient, httpLink } from '@trpc/client';

export function createTestTrpcClient(baseUrl: string) {
  return createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
      }),
    ],
  });
}
