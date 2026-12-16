import { Injectable } from '@nestjs/common';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { PortableHistorySanitizer } from './portable-history-sanitizer.service';
import {
  type PortableConversationDocument,
  type PortableTaskDocument,
  serializePortableConversationMarkdown,
  serializePortableTaskMarkdown,
} from './portable-zed-history.codec';

/**
 * Writes sanitized pure Zed Markdown files for conversations and agency tasks
 * directly into `.agents/` via atomic temp-file rename. Zero `.ndjson`, zero `.lock`.
 */
@Injectable()
export class PortableHistoryProjectionService {
  constructor(
    private readonly filesystem: PortableFilesystem,
    private readonly sanitizer: PortableHistorySanitizer,
  ) {}

  async writeConversationMarkdown(portableRoot: string, relativePath: string, document: PortableConversationDocument): Promise<string> {
    const sanitized = this.sanitizer.sanitize(document) as PortableConversationDocument;
    const content = serializePortableConversationMarkdown(sanitized);
    await this.filesystem.writeTextAtomic(portableRoot, relativePath, content);
    return relativePath;
  }

  async writeTaskMarkdown(portableRoot: string, relativePath: string, document: PortableTaskDocument): Promise<string> {
    const sanitized = this.sanitizer.sanitize(document) as PortableTaskDocument;
    const content = serializePortableTaskMarkdown(sanitized);
    await this.filesystem.writeTextAtomic(portableRoot, relativePath, content);
    return relativePath;
  }

  async removeFile(portableRoot: string, relativePath: string): Promise<void> {
    await this.filesystem.remove(portableRoot, relativePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
