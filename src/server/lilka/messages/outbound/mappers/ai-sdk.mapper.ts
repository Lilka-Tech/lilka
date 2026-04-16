import { Injectable } from '@nestjs/common';
import type { CallSettings, ModelMessage } from 'ai';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { MessageEntity } from '../../domain/entities/message.entity';
import { ParsedUserPrompt } from '../../domain/types/parsed-user-prompt.type';

@Injectable()
export class AiSdkMapper {
  toCallSettings(agent: AgentEntity | undefined, userSettings: UserSettingsEntity): CallSettings {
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
