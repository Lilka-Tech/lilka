import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import type { MarketplaceContextData } from '@server/api/users/inbound/middlewares/marketplace-trpc.context';
import { CurrentApiUserProvider } from '@server/api/users/inbound/providers/current-api-user.provider';

const authenticatedContext: MarketplaceContextData = {
  userId: null,
  externalIdentity: 'auth0|user-1',
  displayName: 'User One',
  email: 'user@example.com',
  avatarUrl: 'https://example.com/avatar.png',
};

const anonymousContext: MarketplaceContextData = {
  userId: null,
  externalIdentity: null,
  displayName: 'Anonymous',
  email: '',
  avatarUrl: null,
};

describe('CurrentApiUserProvider', () => {
  it('provisions authenticated API users and returns their id', async () => {
    const calls: unknown[][] = [];
    const getOrCreateUserUseCase = {
      execute: async (...args: unknown[]) => {
        calls.push(args);
        return { id: 'user-1' };
      },
    } as any;

    const provider = new CurrentApiUserProvider(getOrCreateUserUseCase);

    await expect(provider.requireUserId(authenticatedContext)).resolves.toBe('user-1');
    expect(calls).toEqual([['auth0|user-1', 'User One', 'user@example.com', 'https://example.com/avatar.png']]);
  });

  it('returns null for optional anonymous users without provisioning', async () => {
    let called = false;
    const getOrCreateUserUseCase = {
      execute: async () => {
        called = true;
        return { id: 'user-1' };
      },
    } as any;

    const provider = new CurrentApiUserProvider(getOrCreateUserUseCase);

    await expect(provider.optionalUserId(anonymousContext)).resolves.toBeNull();
    expect(called).toBe(false);
  });

  it('rejects required anonymous users', async () => {
    const provider = new CurrentApiUserProvider({ execute: async () => ({ id: 'user-1' }) } as any);

    await expect(provider.requireUserId(anonymousContext)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
