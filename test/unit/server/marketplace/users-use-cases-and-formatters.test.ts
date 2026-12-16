import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import type { UserEntity } from '@server/api/users/domain/entities/user.entity';
import { GetOrCreateUserUseCase } from '@server/api/users/domain/use-cases/get-or-create-user.use-case';
import { GetSellerProfileUseCase } from '@server/api/users/domain/use-cases/get-seller-profile.use-case';
import { UpdateUserProfileUseCase } from '@server/api/users/domain/use-cases/update-user-profile.use-case';
import { toSellerProfileOutput, toUserOutput, toUserPreferencesOutput } from '@server/api/users/inbound/formatters/user-response.formatter';
import { toUpdateUserPreferencesCommand, toUpdateUserProfileCommand } from '@server/api/users/inbound/mappers/user-command.mapper';
import type { MarketplaceContextData } from '@server/api/users/inbound/middlewares/marketplace-trpc.context';
import { CurrentApiUserProvider } from '@server/api/users/inbound/providers/current-api-user.provider';
import { ListingLookupAdapter } from '@server/api/users/outbound/adapters/listing-lookup.adapter';
import { QueryFailedError } from 'typeorm';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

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

describe('GetOrCreateUserUseCase', () => {
  it('creates user when not found', async () => {
    const store = new Map<string, any>();
    const repo = {
      findByExternalIdentity: async (externalIdentity: string) => {
        for (const u of store.values()) if (u.externalIdentity === externalIdentity) return u;
        return null;
      },
      create: (data: any) => ({ id: `user-${store.size + 1}`, externalIdentity: data.externalIdentity, ...data }),
      save: async (e: any) => {
        store.set(e.id, e);
        return e;
      },
    } as any;
    const useCase = new GetOrCreateUserUseCase(createPinoLoggerMock() as any, repo);
    const user = await useCase.execute('auth0|1', 'Name', 'a@b.com', null);
    expect(user.externalIdentity).toBe('auth0|1');
    expect(user.displayName).toBe('Name');
  });

  it('returns existing user without creating', async () => {
    const existing = { id: 'user-1', externalIdentity: 'auth0|1', displayName: 'Existing' } as any;
    let created = false;
    const repo = {
      findByExternalIdentity: async () => existing,
      create: () => {
        created = true;
        return {};
      },
      save: async (e: any) => e,
    } as any;
    const useCase = new GetOrCreateUserUseCase(createPinoLoggerMock() as any, repo);
    const user = await useCase.execute('auth0|1', 'Other', 'x@y.com', null);
    expect(user).toBe(existing);
    expect(created).toBe(false);
  });

  it('re-fetches on race condition (QueryFailedError)', async () => {
    const eventualUser = { id: 'user-1', externalIdentity: 'auth0|1', displayName: 'Race' } as any;
    let findCalls = 0;
    const repo = {
      findByExternalIdentity: async () => {
        findCalls++;
        return findCalls === 1 ? null : eventualUser;
      },
      create: (data: any) => ({ id: 'user-1', ...data }),
      save: async () => {
        throw new QueryFailedError('INSERT', [], new Error('duplicate'));
      },
    } as any;
    const useCase = new GetOrCreateUserUseCase(createPinoLoggerMock() as any, repo);
    const user = await useCase.execute('auth0|1', 'Name', 'a@b.com', null);
    expect(user).toBe(eventualUser);
    expect(findCalls).toBe(2);
  });

  it('rethrows non-QueryFailedError from save', async () => {
    const repo = {
      findByExternalIdentity: async () => null,
      create: (data: any) => ({ id: 'user-1', ...data }),
      save: async () => {
        throw new Error('boom');
      },
    } as any;
    const useCase = new GetOrCreateUserUseCase(createPinoLoggerMock() as any, repo);
    await expect(useCase.execute('auth0|1', 'Name', 'a@b.com', null)).rejects.toThrow('boom');
  });
});

describe('GetSellerProfileUseCase & ListingLookupAdapter', () => {
  it('returns seller with listingsCount by id', async () => {
    const seller = { id: 's1', externalIdentity: 'auth0|s1', displayName: 'S' };
    const repo = { findById: async (id: string) => (id === 's1' ? seller : null) } as any;
    const listingLookup = { countPublishedBySeller: async () => 7 } as any;
    const useCase = new GetSellerProfileUseCase(createPinoLoggerMock() as any, repo, listingLookup);
    const result = await useCase.execute('s1');
    expect(result.id).toBe('s1');
    expect(result.listingsCount).toBe(7);
  });

  it('returns seller with zero listingsCount when lookup reports zero', async () => {
    const seller = { id: 's2', externalIdentity: 'auth0|s2', displayName: 'S2' };
    const repo = { findById: async () => seller } as any;
    const listingLookup = { countPublishedBySeller: async () => 0 } as any;
    const useCase = new GetSellerProfileUseCase(createPinoLoggerMock() as any, repo, listingLookup);
    const result = await useCase.execute('s2');
    expect(result.id).toBe('s2');
    expect(result.listingsCount).toBe(0);
  });

  it('throws NotFoundException when seller not found', async () => {
    const repo = { findById: async () => null } as any;
    const listingLookup = { countPublishedBySeller: async () => 0 } as any;
    const useCase = new GetSellerProfileUseCase(createPinoLoggerMock() as any, repo, listingLookup);
    await expect(useCase.execute('missing')).rejects.toThrow('Seller not found');
  });

  it('ListingLookupAdapter does not count marketplace listings from the platform API', async () => {
    const adapter = new ListingLookupAdapter();
    await expect(adapter.countPublishedBySeller('seller-1')).resolves.toBe(0);
  });
});

describe('UpdateUserProfileUseCase', () => {
  it('updates only provided fields', async () => {
    const user = { id: 'u1', externalIdentity: 'auth0|1', displayName: 'Old', bio: 'old bio', avatarUrl: 'old-avatar' };
    const repo = { findByExternalIdentity: async () => user, save: async (e: any) => e } as any;
    const useCase = new UpdateUserProfileUseCase(createPinoLoggerMock() as any, repo);
    const result = await useCase.execute('auth0|1', { displayName: 'New' });
    expect(result.displayName).toBe('New');
    expect(result.bio).toBe('old bio');
    expect(result.avatarUrl).toBe('old-avatar');
  });

  it('updates bio and avatarUrl when provided', async () => {
    const user = { id: 'u1', externalIdentity: 'auth0|1', displayName: 'Old', bio: 'old', avatarUrl: 'old' };
    const repo = { findByExternalIdentity: async () => user, save: async (e: any) => e } as any;
    const useCase = new UpdateUserProfileUseCase(createPinoLoggerMock() as any, repo);
    const result = await useCase.execute('auth0|1', { bio: 'new bio', avatarUrl: 'new-avatar' });
    expect(result.bio).toBe('new bio');
    expect(result.avatarUrl).toBe('new-avatar');
    expect(result.displayName).toBe('Old');
  });

  it('throws NotFoundException when user does not exist', async () => {
    const repo = { findByExternalIdentity: async () => null, save: async (e: any) => e } as any;
    const useCase = new UpdateUserProfileUseCase(createPinoLoggerMock() as any, repo);
    await expect(useCase.execute('auth0|x', { displayName: 'X' })).rejects.toThrow('User not found');
  });
});

function buildUserEntity(overrides: Partial<UserEntity> = {}): UserEntity {
  return {
    id: 'user-id',
    externalIdentity: 'auth0|user',
    displayName: 'Ada',
    email: 'ada@example.com',
    avatarUrl: null,
    bio: 'Builder',
    defaultTemperature: 0.7,
    defaultTopP: null,
    defaultPresencePenalty: null,
    defaultFrequencyPenalty: null,
    defaultTimeout: 120000,
    preferences: { theme: 'dark' },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as UserEntity;
}

describe('user inbound formatters and mappers', () => {
  it('formats user profile output without private identity fields', () => {
    const output = toUserOutput(buildUserEntity());

    expect(output).toEqual({
      id: 'user-id',
      displayName: 'Ada',
      email: 'ada@example.com',
      avatarUrl: null,
      bio: 'Builder',
    });
    expect('externalIdentity' in output).toBe(false);
  });

  it('formats seller profile output with listing count', () => {
    expect(toSellerProfileOutput({ ...buildUserEntity({ avatarUrl: 'https://example.com/avatar.png' }), listingsCount: 7 })).toEqual({
      id: 'user-id',
      displayName: 'Ada',
      avatarUrl: 'https://example.com/avatar.png',
      bio: 'Builder',
      listingsCount: 7,
    });
  });

  it('formats user preferences output for nullable and populated fields', () => {
    expect(toUserPreferencesOutput(buildUserEntity())).toEqual({
      revision: 0,
      defaultTemperature: 0.7,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 120000,
      preferences: { theme: 'dark' },
    });

    expect(
      toUserPreferencesOutput(
        buildUserEntity({
          defaultTemperature: 0.5,
          defaultTopP: 0.9,
          defaultPresencePenalty: 0.1,
          defaultFrequencyPenalty: 0.2,
          defaultTimeout: 60000,
        }),
      ),
    ).toEqual({
      revision: 0,
      defaultTemperature: 0.5,
      defaultTopP: 0.9,
      defaultPresencePenalty: 0.1,
      defaultFrequencyPenalty: 0.2,
      defaultTimeout: 60000,
      preferences: { theme: 'dark' },
    });
  });

  it('maps profile and preference updates to domain commands', () => {
    expect(toUpdateUserProfileCommand({ displayName: 'Grace', bio: null, avatarUrl: null })).toEqual({
      displayName: 'Grace',
      bio: null,
      avatarUrl: null,
    });

    expect(toUpdateUserPreferencesCommand({ defaultTemperature: 0.5, preferences: { model: 'fast' } })).toEqual({
      defaultTemperature: 0.5,
      defaultTopP: undefined,
      defaultPresencePenalty: undefined,
      defaultFrequencyPenalty: undefined,
      defaultTimeout: undefined,
      preferences: { model: 'fast' },
    });
  });
});
