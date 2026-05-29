import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createTRPCClient, httpLink } from '@trpc/client';
import { UsersModule } from '@/server/api/users/users.module';
import { createMarketplaceE2EApp } from './setup';

let app: any;
let baseUrl: string;
let trpc: any;

beforeAll(async () => {
  ({ app, baseUrl } = await createMarketplaceE2EApp([UsersModule]));

  trpc = createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
      }),
    ],
  });
});

afterAll(async () => {
  await app.close();
});

describe('Marketplace auth E2E', () => {
  it('rejects user mutations without Authorization when API_DEV_AUTH is not enabled', async () => {
    await expect(trpc.userRouter.getMyProfile.query()).rejects.toThrow('Authentication required');

    await expect(
      trpc.userRouter.updateMyProfile.mutate({ displayName: 'No auth update' }),
    ).rejects.toThrow('Authentication required');
  });
});
