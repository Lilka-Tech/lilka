import { describe, expect, it } from 'bun:test';
import type { UserEntity } from '@server/api/users/domain/entities/user.entity';
import { toSellerProfileOutput, toUserOutput, toUserPreferencesOutput } from '@server/api/users/inbound/formatters/user-response.formatter';

function user(overrides: Partial<UserEntity> = {}): UserEntity {
  return {
    id: 'user-id',
    externalIdentity: 'auth0|user',
    displayName: 'User',
    email: 'user@example.com',
    avatarUrl: 'https://example.com/avatar.png',
    bio: 'Builder',
    defaultTemperature: 0.5,
    defaultMaxTokens: 1000,
    defaultTopP: 0.9,
    defaultPresencePenalty: 0.1,
    defaultFrequencyPenalty: 0.2,
    defaultTimeout: 60000,
    preferences: { theme: 'dark' },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as UserEntity;
}

describe('user response formatters', () => {
  it('formats public user profile fields', () => {
    expect(toUserOutput(user())).toEqual({
      id: 'user-id',
      displayName: 'User',
      email: 'user@example.com',
      avatarUrl: 'https://example.com/avatar.png',
      bio: 'Builder',
    });
  });

  it('formats seller profile fields with listing counts', () => {
    expect(toSellerProfileOutput({ ...user(), listingsCount: 7 })).toEqual({
      id: 'user-id',
      displayName: 'User',
      avatarUrl: 'https://example.com/avatar.png',
      bio: 'Builder',
      listingsCount: 7,
    });
  });

  it('formats user preference fields', () => {
    expect(toUserPreferencesOutput(user())).toEqual({
      defaultTemperature: 0.5,
      defaultMaxTokens: 1000,
      defaultTopP: 0.9,
      defaultPresencePenalty: 0.1,
      defaultFrequencyPenalty: 0.2,
      defaultTimeout: 60000,
      preferences: { theme: 'dark' },
    });
  });
});
