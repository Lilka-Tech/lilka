import { describe, expect, it } from 'bun:test';
import { AiSdkMapper } from '@/server/lilka/messages/outbound/mappers/ai-sdk.mapper';

describe('AiSdkMapper', () => {
  it('maps generation settings from agent and user settings', () => {
    const mapper = new AiSdkMapper();
    const settings = mapper.toCallSettings({ temperature: 0.5, maxTokens: 4096 } as any, { defaultTemperature: 0.7, defaultTimeout: 60000 } as any);

    expect(settings.temperature).toBe(0.5);
    expect(settings.maxOutputTokens).toBe(4096);
    expect(settings.abortSignal).toBeInstanceOf(AbortSignal);
  });
});
