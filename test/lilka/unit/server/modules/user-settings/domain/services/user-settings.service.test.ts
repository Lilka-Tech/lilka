import { describe, expect, it } from 'bun:test';
import { UserSettingsService } from '@/server/modules/lilka/user-settings/domain/services/user-settings.service';

describe('UserSettingsService', () => {
  it('queries user settings by id', async () => {
    let capturedArgs: any;

    const service = new UserSettingsService(
      {
        findOneOrFail: async (args: any) => {
          capturedArgs = args;
          return { id: 's-1', toolExecutionMode: 'auto' };
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
      } as any,
      {
        find: async () => [],
        create: (data: any) => data,
        save: async (data: any) => data,
        delete: async () => ({ affected: 1 }),
      } as any,
    );

    const result = await service.getOrCreateUserSettings('s-1');
    expect(result.id).toBe('s-1');
    expect(capturedArgs.relations).toContain('modelPreferences');
  });
});
