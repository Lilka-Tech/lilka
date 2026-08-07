import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { KnowledgeChunkType } from '@/server/shared/enums/knowledge-labs/knowledge-chunk-type.enum';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';
import { KnowledgeChunkRepository } from '../repositories/knowledge-chunk.repository';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';

@Injectable()
export class ProcessKnowledgeSourceUseCase {
  constructor(
    @InjectPinoLogger(ProcessKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    private readonly chunkRepository: KnowledgeChunkRepository,
  ) {}

  async execute(sourceId: UUID) {
    const source = await this.sourceRepository.findById(sourceId);
    this.logger.info(`Processing source ${source.id} (${source.sourceType})`);

    await this.sourceRepository.update(source.id, { status: KnowledgeSourceStatus.PROCESSING });

    try {
      await this.chunkRepository.deleteBySourceId(source.id);
      const rawContent = await this.resolveContent(source);

      if (!rawContent) {
        await this.sourceRepository.update(source.id, {
          status: KnowledgeSourceStatus.FAILED,
          errorMessage: 'No content could be resolved from source',
        });
        return;
      }

      const chunks = this.chunkContent(rawContent, source);
      const savedChunks = await this.chunkRepository.createMany(
        chunks.map((chunk, index) => ({
          sourceId: source.id,
          labId: source.labId,
          chunkType: chunk.type,
          content: chunk.content,
          position: index,
          heading: chunk.heading ?? null,
          entities: chunk.entities ?? [],
          metadata: chunk.metadata ?? null,
        })),
      );

      const contentHash = this.computeHash(rawContent);
      await this.sourceRepository.update(source.id, {
        status: KnowledgeSourceStatus.INDEXED,
        chunkCount: savedChunks.length,
        contentHash,
        errorMessage: null,
      });

      this.logger.info(`Source ${source.id} processed: ${savedChunks.length} chunks created`);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to process source ${source.id}: ${errorMsg}`);
      await this.sourceRepository.update(source.id, {
        status: KnowledgeSourceStatus.FAILED,
        errorMessage: errorMsg,
      });
    }
  }

  private async resolveContent(source: KnowledgeSourceEntity): Promise<string | null> {
    switch (source.sourceType) {
      case KnowledgeSourceType.TEXT:
      case KnowledgeSourceType.CODE:
        return source.content ?? null;
      case KnowledgeSourceType.FILE:
        return this.readFileContent(source.uri);
      case KnowledgeSourceType.URL:
        return this.fetchUrlContent(source.uri);
      default:
        return source.content ?? null;
    }
  }

  private async readFileContent(uri: string | null | undefined): Promise<string | null> {
    if (!uri) return null;
    try {
      const file = Bun.file(uri);
      return await file.text();
    } catch {
      return null;
    }
  }

  private async fetchUrlContent(uri: string | null | undefined): Promise<string | null> {
    if (!uri) return null;
    try {
      const response = await fetch(uri);
      if (!response.ok) return null;
      return await response.text();
    } catch {
      return null;
    }
  }

  private chunkContent(
    content: string,
    source: KnowledgeSourceEntity,
  ): { type: KnowledgeChunkType; content: string; heading?: string; entities?: string[]; metadata?: Record<string, unknown> }[] {
    if (source.sourceType === KnowledgeSourceType.CODE) {
      return this.chunkCode(content, source);
    }
    return this.chunkText(content);
  }

  private chunkText(
    content: string,
  ): { type: KnowledgeChunkType; content: string; heading?: string; entities?: string[]; metadata?: Record<string, unknown> }[] {
    const chunks: { type: KnowledgeChunkType; content: string; heading?: string; entities?: string[] }[] = [];
    const sections = content.split(/\n(?=#{1,6}\s)/);

    for (const section of sections) {
      if (!section.trim()) continue;

      const headingMatch = section.match(/^(#{1,6})\s+(.+?)$/m);
      const heading = headingMatch ? headingMatch[2] : undefined;
      const body = headingMatch ? section.slice(headingMatch[0].length).trim() : section.trim();

      if (heading) {
        chunks.push({ type: KnowledgeChunkType.HEADING, content: heading, heading });
      }

      const paragraphs = body.split(/\n\n+/);
      for (const paragraph of paragraphs) {
        const trimmed = paragraph.trim();
        if (!trimmed) continue;
        if (trimmed.length > 2000) {
          const subChunks = this.splitBySize(trimmed, 1500);
          for (const sub of subChunks) {
            chunks.push({ type: KnowledgeChunkType.TEXT, content: sub, heading });
          }
        } else {
          chunks.push({ type: KnowledgeChunkType.TEXT, content: trimmed, heading });
        }
      }
    }

    return chunks.length > 0 ? chunks : [{ type: KnowledgeChunkType.TEXT, content: content.slice(0, 2000) }];
  }

  private chunkCode(
    content: string,
    source: KnowledgeSourceEntity,
  ): { type: KnowledgeChunkType; content: string; heading?: string; entities?: string[]; metadata?: Record<string, unknown> }[] {
    const chunks: { type: KnowledgeChunkType; content: string; heading?: string; entities?: string[]; metadata?: Record<string, unknown> }[] = [];
    const lines = content.split('\n');
    const chunkSize = 80;

    for (let i = 0; i < lines.length; i += chunkSize) {
      const slice = lines.slice(i, i + chunkSize).join('\n');
      if (slice.trim()) {
        chunks.push({
          type: KnowledgeChunkType.CODE,
          content: slice,
          metadata: { startLine: i + 1, endLine: Math.min(i + chunkSize, lines.length), fileName: source.name },
        });
      }
    }

    return chunks.length > 0 ? chunks : [{ type: KnowledgeChunkType.CODE, content: content.slice(0, 3000) }];
  }

  private splitBySize(text: string, maxSize: number): string[] {
    const result: string[] = [];
    let remaining = text;
    while (remaining.length > maxSize) {
      let splitAt = remaining.lastIndexOf(' ', maxSize);
      if (splitAt < maxSize * 0.5) splitAt = maxSize;
      result.push(remaining.slice(0, splitAt));
      remaining = remaining.slice(splitAt).trimStart();
    }
    if (remaining) result.push(remaining);
    return result;
  }

  private computeHash(content: string): string {
    const hasher = new Bun.CryptoHasher('sha256');
    hasher.update(content);
    return hasher.digest('hex');
  }
}
