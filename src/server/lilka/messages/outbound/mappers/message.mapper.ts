import { Injectable } from '@nestjs/common';
import { AgentEntity } from '@server/lilka/agents/domain/entities/agent.entity';
import { UserSettingsEntity } from '@server/lilka/user-settings/domain/entities/user-settings.entity';
import type { CallSettings, ModelMessage } from 'ai';
import { MessageMapperContract } from '../../domain/contracts/message-mapper.contract';
import { MessageEntity } from '../../domain/entities/message.entity';
import { FileContentHelper } from '../../domain/helpers/file-content.helper';

import { ParsedUserPrompt } from '../../domain/types/parsed-user-prompt.type';

@Injectable()
export class MessageMapper extends MessageMapperContract {
  mapGenerationSettings(
    agent: AgentEntity | undefined,
    userSettings: UserSettingsEntity,
  ): CallSettings {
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

  parseUserPromptFilesParts(prompt: string): ParsedUserPrompt[] {
    const attachments: AttachmentMatch[] = [];

    this.extractUrls(prompt, attachments);
    this.extractFiles(prompt, attachments);
    this.sortAttachmentsByTextPosition(attachments);

    if (attachments.length === 0) return [{ type: 'text', text: prompt }];

    const parts = this.generateParts(prompt, attachments);

    return [
      {
        type: 'text',
        text: this.getTextWithoutAttachments(parts),
      },
      ...parts.filter((p) => p.type === 'file'),
    ];
  }

  private getTextWithoutAttachments(parts: ParsedUserPrompt[]): string {
    return parts
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join(' ');
  }

  private getMediaType(pathOrUrl: string): string {
    const fileExtension = pathOrUrl.split('.').pop()?.toLowerCase();
    if (fileExtension && FileContentHelper.MEDIA_TYPE_MAP[`.${fileExtension}`]) {
      return FileContentHelper.MEDIA_TYPE_MAP[`.${fileExtension}`];
    }
    return FileContentHelper.DEFAULT_MEDIA_TYPE;
  }

  private isUrl(str: string): boolean {
    return str.startsWith('http://') || str.startsWith('https://') || str.startsWith('www.');
  }

  private extractUrls(prompt: string, attachments: AttachmentMatch[]): void {
    for (const match of prompt.matchAll(FileContentHelper.URL_REGEX)) {
      attachments.push({
        match: match[0],
        index: match.index,
      });
    }
  }

  private extractFiles(prompt: string, attachments: AttachmentMatch[]): void {
    for (const match of prompt.matchAll(FileContentHelper.FILE_PATH_REGEX)) {
      const value = match[0];

      if (!this.isUrl(value)) {
        attachments.push({
          match: value,
          index: match.index,
        });
      }
    }
  }

  private sortAttachmentsByTextPosition(attachments: AttachmentMatch[]): void {
    attachments.sort((a, b) => a.index - b.index);
  }

  private generateParts(prompt: string, attachments: AttachmentMatch[]): ParsedUserPrompt[] {
    const parts: ParsedUserPrompt[] = [];
    let cursorIndex = 0;

    for (const attachment of attachments) {
      const startAttachmentIndex = attachment.index;
      const endAttachmentIndex = startAttachmentIndex + attachment.match.length;

      if (cursorIndex < startAttachmentIndex) {
        const text = prompt.slice(cursorIndex, startAttachmentIndex).trim();

        if (text) {
          parts.push({ type: 'text', text });
        }
      }

      parts.push({
        type: 'file',
        mediaType: this.getMediaType(attachment.match),
        url: attachment.match,
      });

      cursorIndex = endAttachmentIndex;
    }

    if (cursorIndex < prompt.length) {
      const text = prompt.slice(cursorIndex).trim();
      if (text) {
        parts.push({ type: 'text', text });
      }
    }

    return parts;
  }
}

interface AttachmentMatch {
  match: string;
  index: number;
}
