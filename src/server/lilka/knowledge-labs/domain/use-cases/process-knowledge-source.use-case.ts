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
import { EntityExtractorService } from '../services/entity-extractor.service';
import { KnowledgeGraphService } from '../services/knowledge-graph.service';
import { KnowledgeSourceExtractorService } from '../services/knowledge-source-extractor.service';
import { KnowledgeVectorStoreService } from '../services/knowledge-vector-store.service';
import { LocalEmbeddingProviderService } from '../services/local-embedding-provider.service';

@Injectable()
export class ProcessKnowledgeSourceUseCase {
  private readonly processing = new Map<UUID, Promise<void>>();

  hasActiveProcessing(): boolean {
    return this.processing.size > 0;
  }

  constructor(
    @InjectPinoLogger(ProcessKnowledgeSourceUseCase.name)
    private readonly logger: PinoLogger,
    private readonly sourceRepository: KnowledgeSourceRepository,
    private readonly chunkRepository: KnowledgeChunkRepository,
    private readonly extractor: KnowledgeSourceExtractorService,
    private readonly embeddings: LocalEmbeddingProviderService,
    private readonly entityExtractor: EntityExtractorService,
    private readonly graphService: KnowledgeGraphService,
    private readonly vectorStore: KnowledgeVectorStoreService,
    @InjectRepository(KnowledgeSourceVersionEntity)
    private readonly versionRepository: Repository<KnowledgeSourceVersionEntity>,
    @InjectRepository(KnowledgeIngestionJobEntity)
    private readonly jobRepository: Repository<KnowledgeIngestionJobEntity>,
  ) {}

  async execute(sourceId: UUID): Promise<void> {
    const pending = this.processing.get(sourceId);
    if (pending) return pending;
    const processing = this.processSource(sourceId);
    this.processing.set(sourceId, processing);
    try {
      await processing;
    } finally {
      this.processing.delete(sourceId);
    }
  }

  private async processSource(sourceId: UUID) {
    const source = await this.sourceRepository.findById(sourceId);
    if (source.status === KnowledgeSourceStatus.DISABLED) throw new BadRequestException('Disabled Knowledge sources cannot be processed');
    this.logger.info(`Processing source ${source.id} (${source.sourceType})`);

    const jobKey = `source:${source.id}:revision:${source.updatedAt?.toISOString() ?? source.contentHash ?? 'pending'}`;
    let job = await this.jobRepository.findOne({ where: { idempotencyKey: jobKey } });
    if (job?.status === 'running') return;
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

    let processingVersionId: UUID | null = null;
    try {
      const extracted = await this.extractor.extract(source);
      const rawContent = extracted.content;

      if (!rawContent.trim()) throw new BadRequestException('No content could be resolved from source');
      if ((await this.jobRepository.findOne({ where: { id: job.id } }))?.status === 'cancelled') return;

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
      processingVersionId = version.id;
      await this.jobRepository.update(job.id, { sourceVersionId: version.id, stage: 'indexing', progress: 0.55 });
      await this.sourceRepository.update(source.id, { status: KnowledgeSourceStatus.INDEXING });
      const chunks = this.chunkContent(rawContent, source);
      const maxChunks = Number(process.env.LILKA_KNOWLEDGE_MAX_CHUNKS_PER_SOURCE ?? 10_000);
      if (chunks.length > maxChunks) throw new BadRequestException(`Knowledge source chunk quota exceeded (${maxChunks})`);
      const vectors = await this.embeddings.embedMany(
        chunks.map((chunk) => chunk.content),
        undefined,
        'passage',
      );
      const savedChunks = await this.chunkRepository.publishSource({
        sourceId: source.id,
        sourceVersionId: version.id,
        jobId: job.id,
        contentHash,
        chunks: chunks.map((chunk, index) => ({
          sourceId: source.id,
          labId: source.labId,
          chunkType: chunk.type,
          content: chunk.content,
          position: index,
          heading: chunk.heading ?? null,
          entities: chunk.entities?.length ? chunk.entities : this.entityExtractor.extract(chunk.content),
          sourceVersionId: version.id,
          metadata: chunk.metadata ?? null,
        })),
      });

      // Native vector store: persist embeddings into the sqlite-vec table keyed by chunk id. Kept
      // outside publishSource so a vector outage degrades to lexical-only retrieval instead of
      // failing ingestion. ensureConfigured rebuilds the vec table when the model/dimension changes.
      await this.syncVectors(savedChunks, vectors);

      this.logger.info(`Source ${source.id} processed: ${savedChunks.length} chunks created`);
      try {
        await this.graphService.rebuildForLab(source.labId);
      } catch (error) {
        // Non-fatal: the graph is a derived projection; a rebuild failure must not fail ingestion.
        this.logger.warn(`Graph rebuild for lab ${source.labId} failed (non-fatal): ${error instanceof Error ? error.message : String(error)}`);
      }
    } catch (error) {
      const currentJob = await this.jobRepository.findOne({ where: { id: job.id } });
      if (currentJob?.status === 'cancelled') {
        if (processingVersionId && processingVersionId !== source.publishedVersionId)
          await this.versionRepository.update(processingVersionId, { status: 'disabled' });
        return;
      }
      const currentSource = await this.sourceRepository.findById(source.id);
      if (currentSource.status === KnowledgeSourceStatus.DISABLED) {
        await this.jobRepository.update(job.id, { status: 'cancelled', leaseOwner: null, leaseExpiresAt: null });
        return;
      }
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to process source ${source.id}: ${errorMsg}`);
      const hasPublishedVersion = Boolean(source.publishedVersionId);
      await this.sourceRepository.update(source.id, {
        status: hasPublishedVersion ? KnowledgeSourceStatus.READY : KnowledgeSourceStatus.FAILED,
        errorMessage: errorMsg,
      });
      if (processingVersionId && processingVersionId !== source.publishedVersionId) {
        await this.versionRepository.update(processingVersionId, { status: 'failed', errorMessage: errorMsg.slice(0, 2_000) });
      }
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

  /**
   * Persists chunk embeddings into the native sqlite-vec store. Configures the store to the model's
   * dimension (rebuilding the vec table if the model/dimension changed) and upserts one vector per
   * saved chunk. Non-fatal: a vector-store failure leaves lexical (FTS) retrieval fully functional.
   */
  private async syncVectors(savedChunks: { id: UUID }[], vectors: number[][] | null): Promise<void> {
    if (!vectors || vectors.length === 0 || savedChunks.length === 0) return;
    const dimension = vectors[0]?.length ?? 0;
    if (dimension === 0) return;
    try {
      const activeModel = typeof this.embeddings.activeModelKey === 'function' ? await this.embeddings.activeModelKey() : this.embeddings.model;
      await this.vectorStore.ensureConfigured({ dimension, model: activeModel });
      for (let index = 0; index < savedChunks.length; index++) {
        const vector = vectors[index];
        if (vector && vector.length === dimension) await this.vectorStore.upsert(savedChunks[index].id, vector);
      }
    } catch (error) {
      this.logger.warn(`sqlite-vec sync failed (retrieval degrades to lexical): ${error instanceof Error ? error.message : String(error)}`);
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
