import { describe, expect, it } from 'bun:test';
import { UserSettingsFormatter } from '@/server/lilka/user-settings/inbound/formatters/user-settings.formatter';
import { UserSettingsRouter } from '@/server/lilka/user-settings/inbound/routers/user-settings.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UserSettingsRouter', () => {
  it('delegates queryUserSettings to the proper use-case', async () => {
    const settings = {
      id: 's-1',
      toolExecutionMode: 'auto',
      enableStreaming: true,
      defaultTemperature: 0.7,
      defaultMaxTokens: null,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 60000,
    } as any;

    const formatter = new UserSettingsFormatter();
    const router = new UserSettingsRouter(
      createPinoLoggerMock() as any,
      { execute: async () => settings } as any,
      { execute: async () => settings } as any,
      { execute: async () => settings } as any,
      { execute: async () => ({}) } as any,
      { execute: async () => true } as any,
      { execute: async () => [] } as any,
      formatter,
    );

    const result = await router.queryUserSettings();
    expect(result).toEqual(formatter.toUserSettingsResponse(settings));
  });
});
