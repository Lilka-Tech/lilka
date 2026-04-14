import { describe, expect, it } from 'bun:test';
import { MessageMapper } from '@/server/lilka/messages/outbound/mappers/message.mapper';

describe('MessageMapper', () => {
  it('parses plain text prompt without files', () => {
    const mapper = new MessageMapper();
    const parts = mapper.parseUserPromptFilesParts('hello world');

    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe('text');
    expect((parts[0] as any).text).toBe('hello world');
  });

  it('maps generation settings from agent and user settings', () => {
    const mapper = new MessageMapper();
    const settings = mapper.mapGenerationSettings(
      { temperature: 0.5, maxTokens: 4096 } as any,
      { defaultTemperature: 0.7, defaultTimeout: 60000 } as any,
    );

    expect(settings.temperature).toBe(0.5);
    expect(settings.maxOutputTokens).toBe(4096);
    expect(settings.abortSignal).toBeInstanceOf(AbortSignal);
  });
});
