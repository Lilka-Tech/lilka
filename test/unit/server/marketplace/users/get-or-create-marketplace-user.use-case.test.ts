import { describe, expect, it } from 'bun:test';
import { GetOrCreateMarketplaceUserUseCase } from '@server/marketplace/users/domain/use-cases/get-or-create-marketplace-user.use-case';
import { QueryFailedError } from 'typeorm';

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as any;

describe('GetOrCreateMarketplaceUserUseCase', () => {
  it('creates user when not found', async () => {
    const store = new Map<string, any>();
    const repo = {
      findByExternalIdentity: async (externalIdentity: string) => {
        for (const u of store.values()) if (u.externalIdentity === externalIdentity) return u;
        return null;
      },
      createDraft: (data: any) => ({ id: `user-${store.size + 1}`, externalIdentity: data.externalIdentity, ...data }),
      save: async (e: any) => {
        store.set(e.id, e);
        return e;
      },
    } as any;
    const useCase = new GetOrCreateMarketplaceUserUseCase(noopLogger, repo);
    const [user, error] = await useCase.execute('auth0|1', 'Name', 'a@b.com', null);
    expect(error).toBeNull();
    expect(user!.externalIdentity).toBe('auth0|1');
    expect(user!.displayName).toBe('Name');
  });

  it('returns existing user without creating', async () => {
    const existing = { id: 'user-1', externalIdentity: 'auth0|1', displayName: 'Existing' } as any;
    let created = false;
    const repo = {
      findByExternalIdentity: async () => existing,
      createDraft: () => {
        created = true;
        return {};
      },
      save: async (e: any) => e,
    } as any;
    const useCase = new GetOrCreateMarketplaceUserUseCase(noopLogger, repo);
    const [user, error] = await useCase.execute('auth0|1', 'Other', 'x@y.com', null);
    expect(error).toBeNull();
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
      createDraft: (data: any) => ({ id: 'user-1', ...data }),
      save: async () => {
        throw new QueryFailedError('INSERT', [], new Error('duplicate'));
      },
    } as any;
    const useCase = new GetOrCreateMarketplaceUserUseCase(noopLogger, repo);
    const [user, error] = await useCase.execute('auth0|1', 'Name', 'a@b.com', null);
    expect(error).toBeNull();
    expect(user).toBe(eventualUser);
    expect(findCalls).toBe(2);
  });

  it('rethrows non-QueryFailedError from save', async () => {
    const repo = {
      findByExternalIdentity: async () => null,
      createDraft: (data: any) => ({ id: 'user-1', ...data }),
      save: async () => {
        throw new Error('boom');
      },
    } as any;
    const useCase = new GetOrCreateMarketplaceUserUseCase(noopLogger, repo);
    const [user, error] = await useCase.execute('auth0|1', 'Name', 'a@b.com', null);
    expect(user).toBeNull();
    expect(error).toBeInstanceOf(Error);
    expect(error!.message).toBe('boom');
  });
});
