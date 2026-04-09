import { describe, expect, it } from 'bun:test';
import { UserSettingsEntity } from '@/server/modules/lilka/user-settings/domain/entities/user-settings.entity';

describe('UserSettingsEntity', () => {
  it('can be instantiated', () => {
    const entity = new UserSettingsEntity();
    expect(entity).toBeInstanceOf(UserSettingsEntity);
  });
});
