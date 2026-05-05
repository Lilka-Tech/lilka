import { Injectable } from '@nestjs/common';
import type { CallSettings, ModelMessage } from 'ai';
import type { AgentSnapshot, UserSettingsSnapshot } from '../../domain/dtos/messages.dto';
import { ParsedUserPrompt } from '../../domain/dtos/messages.dto';
import { MessageEntity } from '../../domain/entities/message.entity';

@Injectable()
export class AiSdkMapper {
  toCallSettings(agent: AgentSnapshot | undefined, userSettings: UserSettingsSnapshot, abortSignal?: AbortSignal): CallSettings {
    return {
      temperature: agent?.temperature ?? userSettings?.defaultTemperature,
      maxOutputTokens: agent?.maxTokens ?? userSettings?.defaultMaxTokens,
      topP: agent?.topP ?? userSettings?.defaultTopP,
      presencePenalty: agent?.presencePenalty ?? userSettings?.defaultPresencePenalty,
      frequencyPenalty: agent?.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
      abortSignal: this.buildAbortSignal(userSettings?.defaultTimeout, abortSignal),
    };
  }

  private buildAbortSignal(timeoutMs?: number, abortSignal?: AbortSignal): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (timeoutMs && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
    if (abortSignal) signals.push(abortSignal);
    if (signals.length === 0) return undefined;
    if (signals.length === 1) return signals[0];
    return AbortSignal.any(signals);
  }

  toModelMessages(currentPrompt: ParsedUserPrompt[], history: MessageEntity[]): ModelMessage[] {
    const historyMessages = history.map((msg) => {
      const content = Array.isArray(msg.content)
        ? msg.content.map((part) => {
            if (part.type === 'file') {
              const p = part as any;
              return {
                ...p,
                dataUrl: p.dataUrl ? '[Imagem omitida do histórico]' : undefined,
                textPreview: p.textPreview ? this.truncateHistoryText(p.textPreview) : undefined,
              };
            }
            return part;
          })
        : msg.content;

      return {
        role: msg.role === 'tool' ? 'assistant' : msg.role,
        content: content as string | ModelMessage['content'],
        ...(msg.providerOptions ? { providerOptions: msg.providerOptions } : {}),
      } as ModelMessage;
    });

    const currentMessage = {
      role: 'user',
      content: currentPrompt.map((part) => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        if (part.type !== 'file') return { type: 'text', text: '' };
        if (part.mediaType?.startsWith('image/') && part.dataUrl) return { type: 'image', image: part.dataUrl };
        const label = part.name ? `Arquivo: ${part.name}` : 'Arquivo anexado';
        const preview = part.textPreview ? `\n\n${part.textPreview}` : part.url;
        return { type: 'text', text: `${label}\nMIME: ${part.mediaType}${preview ? `\n${preview}` : ''}` };
      }),
    } as ModelMessage;

    return [...historyMessages, currentMessage];
  }

  private truncateHistoryText(text: string, limit = 2000): string {
    if (text.length <= limit) return text;
    return `${text.slice(0, limit)}\n\n[Texto truncado no histórico]`;
  }
}
