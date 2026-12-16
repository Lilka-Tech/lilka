import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { createTRPCClient, httpLink } from '@trpc/client';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { UsersModule } from '@/server/api/users/users.module';
import { createMarketplaceHttpTestApp, type MarketplaceHttpTestApp } from './setup';

const JWT_SECRET = 'marketplace-auth-integration-test-secret-32-chars';

let server: MarketplaceHttpTestApp | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

function createClient(baseUrl: string, headers: Record<string, string> = {}) {
  return createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
        headers: () => headers,
      }),
    ],
  });
}

describe('Marketplace auth HTTP/tRPC integration', () => {
  it('rejects user queries and mutations without Authorization when API_DEV_AUTH is not enabled', async () => {
    server = await createMarketplaceHttpTestApp([UsersModule], { apiDevAuth: false, jwtSecret: null });
    const trpc = createClient(server.baseUrl);

    await expect(trpc.userRouter.getMyProfile.query()).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });

    await expect(trpc.userRouter.updateMyProfile.mutate({ displayName: 'No auth update' })).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });
  });

  it('rejects malformed or tampered JWT bearer tokens and authenticates valid JWT sessions', async () => {
    server = await createMarketplaceHttpTestApp([UsersModule], { apiDevAuth: false, jwtSecret: JWT_SECRET });
    const invalidClient = createClient(server.baseUrl, { Authorization: 'Bearer not-a-valid-jwt' });

    await expect(invalidClient.userRouter.getMyProfile.query()).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', httpStatus: 403 },
    });

    const token = await server.moduleRef.get(ApiAccessTokenService).signAccessToken({
      sub: 'google|auth-integration-user',
      name: 'Auth Integration User',
      email: 'auth-integration@example.invalid',
    });
    const authedClient = createClient(server.baseUrl, { Authorization: `Bearer ${token}` });

    const profile = await authedClient.userRouter.getMyProfile.query();
    expect(profile.displayName).toBe('Auth Integration User');
    expect(profile.email).toBe('auth-integration@example.invalid');

    const updated = await authedClient.userRouter.updateMyProfile.mutate({
      displayName: 'Updated Auth User',
      bio: 'Verified over HTTP tRPC',
    });
    expect(updated.displayName).toBe('Updated Auth User');
    expect(updated.bio).toBe('Verified over HTTP tRPC');
  });

  it('falls back to dev identity only when API_DEV_AUTH is explicitly enabled without JWT secret', async () => {
    server = await createMarketplaceHttpTestApp([UsersModule], { apiDevAuth: true, jwtSecret: null });
    const trpc = createClient(server.baseUrl);

    const profile = await trpc.userRouter.getMyProfile.query();
    expect(profile.displayName).toBe('Dev User');
    expect(profile.email).toBe('dev@localhost');
  });
});
