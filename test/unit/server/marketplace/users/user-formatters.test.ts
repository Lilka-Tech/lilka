import { describe, expect, it } from 'bun:test';
import { toSellerProfileOutput, toUserOutput, toUserPreferencesOutput } from '@server/api/users/inbound/formatters/user-response.formatter';
import { toUpdateUserPreferencesCommand, toUpdateUserProfileCommand } from '@server/api/users/inbound/mappers/user-command.mapper';

const user = {
  id: 'user-id',
  externalIdentity: 'auth0|user',
  displayName: 'Ada',
  email: 'ada@example.com',
  avatarUrl: null,
  bio: 'Builder',
  defaultTemperature: 0.7,
  defaultMaxTokens: 4000,
  defaultTopP: null,
  defaultPresencePenalty: null,
  defaultFrequencyPenalty: null,
  defaultTimeout: 120000,
  preferences: { theme: 'dark' },
};

describe('user inbound formatters and mappers', () => {
  it('formats user profile output without private identity fields', () => {
    const output = toUserOutput(user as any);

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
    expect(toSellerProfileOutput({ ...user, listingsCount: 4 } as any)).toEqual({
      id: 'user-id',
      displayName: 'Ada',
      avatarUrl: null,
      bio: 'Builder',
      listingsCount: 4,
    });
  });

  it('formats user preferences output', () => {
    expect(toUserPreferencesOutput(user as any)).toEqual({
      defaultTemperature: 0.7,
      defaultMaxTokens: 4000,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 120000,
      preferences: { theme: 'dark' },
    });
  });

  it('maps profile updates to a domain command', () => {
    expect(toUpdateUserProfileCommand({ displayName: 'Grace', bio: null, avatarUrl: null })).toEqual({
      displayName: 'Grace',
      bio: null,
      avatarUrl: null,
    });
  });

  it('maps preference updates to a domain command', () => {
    expect(toUpdateUserPreferencesCommand({ defaultTemperature: 0.5, preferences: { model: 'fast' } })).toEqual({
      defaultTemperature: 0.5,
      defaultMaxTokens: undefined,
      defaultTopP: undefined,
      defaultPresencePenalty: undefined,
      defaultFrequencyPenalty: undefined,
      defaultTimeout: undefined,
      preferences: { model: 'fast' },
    });
  });
});
