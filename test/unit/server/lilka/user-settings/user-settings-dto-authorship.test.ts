import { describe, expect, it } from 'bun:test';
import { SyncActiveAccountSchema, UpdateUserSettingsSchema, toUserSettingsResponse } from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';

describe('user settings DTO authorship fields', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  it('accepts a local display name on update', () => {
    const parsed = UpdateUserSettingsSchema.parse({ id, localDisplayName: '  Grace Hopper  ' });
    expect(parsed.localDisplayName).toBe('Grace Hopper');
    expect(UpdateUserSettingsSchema.parse({ id, localDisplayName: null }).localDisplayName).toBeNull();
    expect(UpdateUserSettingsSchema.safeParse({ id, localDisplayName: '' }).success).toBe(false);
  });

  it('accepts an optional display name when syncing an active account', () => {
    expect(SyncActiveAccountSchema.parse({ userId: null }).displayName).toBeUndefined();
    expect(SyncActiveAccountSchema.parse({ userId: id, displayName: 'Ada' }).displayName).toBe('Ada');
  });

  it('exposes localDisplayName and activeAccountName in the response', () => {
    const response = toUserSettingsResponse({
      id,
      activeAccountId: null,
      activeAccountName: null,
      localDisplayName: 'Grace',
      defaultTemperature: 0.7,
      defaultTimeout: 120000,
      transcriptionWhisperModel: 'base',
    } as never);
    expect(response.localDisplayName).toBe('Grace');
    expect(response.activeAccountName).toBeNull();
  });
});
