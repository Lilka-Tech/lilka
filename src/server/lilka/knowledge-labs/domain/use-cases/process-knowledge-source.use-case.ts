import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { KnowledgeChunkType } from '@/server/shared/enums/knowledge-labs/knowledge-chunk-type.enum';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeIngestionJobEntity } from '../entities/knowledge-ingestion-job.entity';
import type { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';
import { KnowledgeSourceVersionEntity } from '../entities/knowledge-source-version.entity';
import { KnowledgeChunkRepository } from '../repositories/knowledge-chunk.repository';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';
import { KnowledgeSourceExtractorService } from '../services/knowledge-source-extractor.service';
import { LocalEmbeddingProviderService } from '../services/local-embedding-provider.service';

@Injectable()
export class ProcessKnowledgeSourceUseCase {
  constructor(
    @InjectPinoLogger(ProcessKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    private readonly chunkRepository: KnowledgeChunkRepository,
    private readonly extractor: KnowledgeSourceExtractorService,
    private readonly embeddings: LocalEmbeddingProviderService,
    @InjectRepository(KnowledgeSourceVersionEntity)
    private readonly versionRepository: Repository<KnowledgeSourceVersionEntity>,
    @InjectRepository(KnowledgeIngestionJobEntity)
    private readonly jobRepository: Repository<KnowledgeIngestionJobEntity>,
  ) {}

  async execute(sourceId: UUID) {
    const source = await this.sourceRepository.findById(sourceId);
    this.logger.info(`Processing source ${source.id} (${source.sourceType})`);

    const jobKey = `source:${source.id}:revision:${source.updatedAt?.toISOString() ?? source.contentHash ?? 'pending'}`;
    let job = await this.jobRepository.findOne({ where: { idempotencyKey: jobKey } });
    if (job?.status === 'running' || job?.status === 'completed') return;
    const maxConcurrentJobs = Number(process.env.LILKA_KNOWLEDGE_MAX_CONCURRENT_JOBS_PER_PROJECT ?? 4);
    const runningJobs = await this.jobRepository.count({ where: { projectId: source.lab.projectId, status: 'running' } });
    if (runningJobs >= maxConcurrentJobs) {
      throw new BadRequestException(`Knowledge ingestion concurrency quota exceeded (${maxConcurrentJobs})`);
    }
    job = await this.jobRepository.save(
      this.jobRepository.create({
        id: job?.id ?? (randomUUID() as UUID),
        projectId: source.lab.projectId,
        labId: source.labId,
        sourceId: source.id,
        idempotencyKey: jobKey,
        status: 'running',
        stage: 'extracting',
        attempt: (job?.attempt ?? 0) + 1,
        progress: 0.05,
        leaseOwner: `local:${process.pid}`,
        leaseExpiresAt: new Date(Date.now() + 10 * 60_000),
        errorMessage: null,
      }),
    );
    await this.sourceRepository.update(source.id, { status: KnowledgeSourceStatus.EXTRACTING });

    try {
      const extracted = await this.extractor.extract(source);
      const rawContent = extracted.content;

      if (!rawContent) {
        await this.sourceRepository.update(source.id, {
          status: KnowledgeSourceStatus.FAILED,
          errorMessage: 'No content could be resolved from source',
        });
        await this.jobRepository.update(job.id, {
          status: 'failed',
          stage: 'extracting',
          progress: 1,
          errorMessage: 'No content could be resolved from source',
          leaseOwner: null,
          leaseExpiresAt: null,
        });
        return;
      }

      const contentHash = this.computeHash(rawContent);
      let version = await this.versionRepository.findOne({ where: { sourceId: source.id, contentHash } });
      if (!version) {
        version = await this.versionRepository.save(
          this.versionRepository.create({
            sourceId: source.id,
            previousVersionId: source.publishedVersionId ?? null,
            status: 'indexing',
            contentHash,
            parser: extracted.parser,
            parserVersion: '1',
            extractedContent: rawContent,
            metadata: extracted.metadata,
          }),
        );
      }
      await this.jobRepository.update(job.id, { sourceVersionId: version.id, stage: 'indexing', progress: 0.55 });
      await this.sourceRepository.update(source.id, { status: KnowledgeSourceStatus.INDEXING });
      const chunks = this.chunkContent(rawContent, source);
      const maxChunks = Number(process.env.LILKA_KNOWLEDGE_MAX_CHUNKS_PER_SOURCE ?? 10_000);
      if (chunks.length > maxChunks) throw new BadRequestException(`Knowledge source chunk quota exceeded (${maxChunks})`);
      const vectors = await this.embeddings.embedMany(chunks.map((chunk) => chunk.content));
      const savedChunks = await this.chunkRepository.replaceSourceChunks(
        source.id,
        chunks.map((chunk, index) => ({
          sourceId: source.id,
          labId: source.labId,
          chunkType: chunk.type,
          content: chunk.content,
          position: index,
          heading: chunk.heading ?? null,
          entities: chunk.entities ?? [],
          sourceVersionId: version.id,
          embedding: vectors?.[index] ?? null,
          metadata: { ...(chunk.metadata ?? {}), embeddingModel: vectors ? this.embeddings.model : null },
        })),
      );

      await this.versionRepository.update(version.id, { status: 'ready' });
      await this.sourceRepository.update(source.id, {
        status: KnowledgeSourceStatus.READY,
        chunkCount: savedChunks.length,
        contentHash,
        publishedVersionId: version.id,
        errorMessage: null,
      });
      await this.jobRepository.update(job.id, { status: 'completed', stage: 'published', progress: 1, leaseOwner: null, leaseExpiresAt: null });

      this.logger.info(`Source ${source.id} processed: ${savedChunks.length} chunks created`);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to process source ${source.id}: ${errorMsg}`);
      await this.sourceRepository.update(source.id, {
        status: KnowledgeSourceStatus.FAILED,
        errorMessage: errorMsg,
      });
      await this.jobRepository.update(job.id, {
        status: 'failed',
        stage: 'failed',
        errorMessage: errorMsg.slice(0, 2_000),
        leaseOwner: null,
        leaseExpiresAt: null,
        nextAttemptAt: new Date(Date.now() + Math.min(60_000 * 2 ** job.attempt, 60 * 60_000)),
      });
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
