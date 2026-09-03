import { describe, expect, it } from 'bun:test';
import { UpdatePreferencesInputSchema, UserPreferencesResponseSchema } from '@/server/api/users/inbound/dtos/user.dto';

describe('remote user preference revision contract', () => {
  it('accepts optimistic revision and a secret-free preference envelope', () => {
    expect(UpdatePreferencesInputSchema.safeParse({ expectedRevision: 2, preferences: { schemaVersion: 1, contextWindowCapTokens: 120000 } }).success).toBe(
      true,
    );
  });

  it('requires a revision in responses', () => {
    const response = {
      revision: 0,
      defaultTemperature: 0.7,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 120000,
      preferences: null,
    };
    expect(UserPreferencesResponseSchema.safeParse(response).success).toBe(true);
    expect(UserPreferencesResponseSchema.safeParse({ ...response, revision: undefined }).success).toBe(false);
  });
});
