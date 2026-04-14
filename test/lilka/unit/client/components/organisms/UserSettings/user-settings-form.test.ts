import { describe, expect, it } from 'bun:test';
import type { UserSettingsDto } from '@/server/modules/lilka/user-settings/inbound/dtos/user-settings.dtos';

describe('user-settings-form helpers', () => {
  it('maps dto values into form state defaults', async () => {
    const { createUserSettingsFormState } = await import(
      '@/client/lilka/features/cowork/components/organisms/UserSettings/user-settings-form.js'
    );

    const settings: UserSettingsDto = {
      id: '11111111-1111-1111-1111-111111111111',
      toolExecutionMode: 'manual',
      enableStreaming: false,
      defaultTemperature: 1.1,
      defaultMaxTokens: 4096,
      defaultTopP: 0.8,
      defaultPresencePenalty: 0.4,
      defaultFrequencyPenalty: -0.2,
      defaultTimeout: 120000,
    };

    expect(createUserSettingsFormState(settings)).toEqual({
      toolExecutionMode: 'manual',
      enableStreaming: false,
      defaultTemperature: 1.1,
      defaultMaxTokens: '4096',
      defaultTopP: '0.8',
      defaultPresencePenalty: '0.4',
      defaultFrequencyPenalty: '-0.2',
      defaultTimeout: 120000,
    });
  });

  it('builds update payload and strips empty numeric fields', async () => {
    const { buildUserSettingsUpdateInput } = await import(
      '@/client/lilka/features/cowork/components/organisms/UserSettings/user-settings-form.js'
    );

    expect(
      buildUserSettingsUpdateInput('11111111-1111-1111-1111-111111111111', {
        toolExecutionMode: 'auto',
        enableStreaming: true,
        defaultTemperature: 0.7,
        defaultMaxTokens: '',
        defaultTopP: '',
        defaultPresencePenalty: '',
        defaultFrequencyPenalty: '',
        defaultTimeout: 600000,
      }),
    ).toEqual({
      id: '11111111-1111-1111-1111-111111111111',
      toolExecutionMode: 'auto',
      enableStreaming: true,
      defaultTemperature: 0.7,
      defaultMaxTokens: undefined,
      defaultTopP: undefined,
      defaultPresencePenalty: undefined,
      defaultFrequencyPenalty: undefined,
      defaultTimeout: 600000,
    });
  });
});
