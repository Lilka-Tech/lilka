import { Injectable } from '@nestjs/common';
import type { CallSettings, ModelMessage } from 'ai';
import { MessageEntity } from '../../domain/entities/message.entity';
import type { AgentSnapshot } from '../../domain/types/agent-snapshot.type';
import { ParsedUserPrompt } from '../../domain/types/parsed-user-prompt.type';
import type { UserSettingsSnapshot } from '../../domain/types/user-settings-snapshot.type';

@Injectable()
export class AiSdkMapper {
  toCallSettings(agent: AgentSnapshot | undefined, userSettings: UserSettingsSnapshot): CallSettings {
    return {
      temperature: agent?.temperature ?? userSettings?.defaultTemperature,
      maxOutputTokens: agent?.maxTokens ?? userSettings?.defaultMaxTokens,
      topP: agent?.topP ?? userSettings?.defaultTopP,
      presencePenalty: agent?.presencePenalty ?? userSettings?.defaultPresencePenalty,
      frequencyPenalty: agent?.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
      abortSignal: AbortSignal.timeout(userSettings?.defaultTimeout),
    };
  }

  toModelMessages(currentPrompt: ParsedUserPrompt[], history: MessageEntity[]): ModelMessage[] {
    const historyMessages = history.map(
      (msg) =>
        ({
          role: msg.role === 'tool' ? 'assistant' : msg.role,
          content: msg.content,
          ...(msg.providerOptions ? { providerOptions: msg.providerOptions } : {}),
        }) as ModelMessage,
    );

    const currentMessage = {
      role: 'user',
      content: currentPrompt.map((part) => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        if (part.type !== 'file') return { type: 'text', text: '' };
        if (part.mediaType?.startsWith('image/')) return { type: 'image', image: part.url };
        return { type: 'text', text: part.url };
      }),
    } as ModelMessage;

    return [...historyMessages, currentMessage];
  }
}
