import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FileContentHelper } from '@/server/shared/helpers/file-content.helper';
import type { MimeType } from '@/server/shared/helpers/mime.helper';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';

@Injectable()
export class UserPromptParserService {
  constructor(
    @InjectPinoLogger(UserPromptParserService.name)
    private readonly logger: PinoLogger,
  ) {}

  parse(prompt: string): ParsedUserPrompt[] {
    this.logger.info(`Parsing user prompt: ${JSON.stringify({ promptLength: prompt.length })}`);
    const references = this.findInlineReferences(prompt);
    const result = references.length === 0 ? [{ type: 'text' as const, text: prompt }] : this.toPromptParts(prompt, references);
    this.logger.info(`Parsed user prompt: ${JSON.stringify({ references: references.length, parts: result.length })}`);
    return result;
  }

  private findInlineReferences(prompt: string): InlineReference[] {
    const references: InlineReference[] = [];
    for (const match of prompt.matchAll(FileContentHelper.urlRegex)) {
      references.push(this.toReference(match));
    }

    for (const match of prompt.matchAll(FileContentHelper.filePathRegex)) {
      const reference = this.toReference(match);
      // A slash inside an ordinary relative path is not a separate absolute
      // attachment: preserve e.g. memory arguments.path=notes/fact.md verbatim.
      const preceding = prompt[reference.start - 1];
      if (preceding && /[\p{L}\p{N}_.~:/-]/u.test(preceding)) continue;
      if (references.some((known) => reference.start >= known.start && reference.end <= known.end)) continue;
      if (!this.isUrl(reference.value)) references.push(reference);
    }

    return references.sort((a, b) => a.start - b.start);
  }

  private toReference(match: RegExpMatchArray): InlineReference {
    const value = match[0];
    const start = match.index ?? 0;
    return { value, start, end: start + value.length };
  }

  private isUrl(value: string): boolean {
    return value.startsWith('http://') || value.startsWith('https://') || value.startsWith('www.');
  }

  private toPromptParts(prompt: string, references: InlineReference[]): ParsedUserPrompt[] {
    const text = this.textWithoutReferences(prompt, references);
    const files = references.map((reference) => this.toFilePart(reference.value));
    return [{ type: 'text', text }, ...files];
  }

  private textWithoutReferences(prompt: string, references: InlineReference[]): string {
    let cursor = 0;
    const chunks: string[] = [];

    for (const reference of references) {
      const text = prompt.slice(cursor, reference.start).trim();
      if (text) chunks.push(text);
      cursor = reference.end;
    }

    const tail = prompt.slice(cursor).trim();
    if (tail) chunks.push(tail);
    return chunks.join(' ');
  }

  private toFilePart(url: string): Extract<ParsedUserPrompt, { type: 'file' }> {
    return {
      type: 'file',
      mediaType: this.getMediaType(url),
      url,
      delivery: 'text',
    };
  }

  private getMediaType(pathOrUrl: string): MimeType {
    return FileContentHelper.getMediaType(pathOrUrl);
  }
}

type InlineReference = {
  value: string;
  start: number;
  end: number;
};
