import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DEFAULT_MEDIA_TYPE, FILE_PATH_REGEX, MEDIA_TYPE_MAP, URL_REGEX } from '../helpers/file-content.helper';
import { ParsedUserPrompt } from '../types/parsed-user-prompt.type';

interface AttachmentMatch {
  match: string;
  index: number;
}

@Injectable()
export class UserPromptParserService {
  constructor(private readonly logger: PinoLogger) {}

  parse(prompt: string): ParsedUserPrompt[] {
    this.logger.info(`input=prompt length="${prompt.length}"`);
    const result = this.parseImpl(prompt);
    this.logger.info(`completed parts=${result.length}`);
    return result;
  }

  private parseImpl(prompt: string): ParsedUserPrompt[] {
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
    if (fileExtension && MEDIA_TYPE_MAP[`.${fileExtension}`]) {
      return MEDIA_TYPE_MAP[`.${fileExtension}`];
    }
    return DEFAULT_MEDIA_TYPE;
  }

  private isUrl(str: string): boolean {
    return str.startsWith('http://') || str.startsWith('https://') || str.startsWith('www.');
  }

  private extractUrls(prompt: string, attachments: AttachmentMatch[]): void {
    for (const match of prompt.matchAll(URL_REGEX)) {
      attachments.push({
        match: match[0],
        index: match.index,
      });
    }
  }

  private extractFiles(prompt: string, attachments: AttachmentMatch[]): void {
    for (const match of prompt.matchAll(FILE_PATH_REGEX)) {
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
