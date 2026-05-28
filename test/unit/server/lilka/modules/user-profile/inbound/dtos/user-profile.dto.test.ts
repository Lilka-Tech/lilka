import { describe, expect, it } from 'bun:test';
import { LinkProfileInputSchema, UserProfileResponseSchema } from '@/server/lilka/user-profile/inbound/dtos/user-profile.dto';

describe('UserProfile DTOs', () => {
  it('validates LinkProfileInput with valid data', () => {
    const result = LinkProfileInputSchema.safeParse({
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: 'https://example.com/avatar.jpg',
    });
    expect(result.success).toBe(true);
  });

  it('validates LinkProfileInput with null avatarUrl', () => {
    const result = LinkProfileInputSchema.safeParse({
      auth0Id: 'github|67890',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
    });
    expect(result.success).toBe(true);
  });

  it('rejects LinkProfileInput with missing auth0Id', () => {
    const result = LinkProfileInputSchema.safeParse({
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
    });
    expect(result.success).toBe(false);
  });

  it('rejects LinkProfileInput with invalid email', () => {
    const result = LinkProfileInputSchema.safeParse({
      auth0Id: 'google-oauth2|12345',
      email: 'not-an-email',
      name: 'Test User',
      avatarUrl: null,
    });
    expect(result.success).toBe(false);
  });

  it('validates UserProfileOutput', () => {
    const result = UserProfileResponseSchema.safeParse({
      id: 'uuid-123',
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: 'https://example.com/avatar.jpg',
      isLinked: true,
      plan: 'free',
    });
    expect(result.success).toBe(true);
  });

  it('validates UserProfileOutput with null fields', () => {
    const result = UserProfileResponseSchema.safeParse({
      id: 'uuid-123',
      auth0Id: null,
      email: null,
      name: null,
      avatarUrl: null,
      isLinked: false,
      plan: 'free',
    });
    expect(result.success).toBe(true);
  });
});
