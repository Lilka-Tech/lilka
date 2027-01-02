import { InjectRepository } from '@nestjs/typeorm';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { LessThan, type Repository } from 'typeorm';
import { UserSettingsRepository } from '@/server/lilka/user-settings/domain/repositories/user-settings.repository';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeIngestionJobEntity } from '../../domain/entities/knowledge-ingestion-job.entity';
import { KnowledgeSourceVersionEntity } from '../../domain/entities/knowledge-source-version.entity';
import { KnowledgeArtifactRepository } from '../../domain/repositories/knowledge-artifact.repository';
import { KnowledgeLabRepository } from '../../domain/repositories/knowledge-lab.repository';
import { KnowledgeNoteRepository } from '../../domain/repositories/knowledge-note.repository';
import { KnowledgeSourceRepository } from '../../domain/repositories/knowledge-source.repository';
import { EnsureProjectDefaultKnowledgeLabService } from '../../domain/services/ensure-project-default-knowledge-lab.service';
import { KnowledgeAccessPolicyService } from '../../domain/services/knowledge-access-policy.service';
import { KnowledgeGraphService } from '../../domain/services/knowledge-graph.service';
import { KnowledgeReconciliationService } from '../../domain/services/knowledge-reconciliation.service';
import { KnowledgeRetrievalService } from '../../domain/services/knowledge-retrieval.service';
import { KnowledgeVectorStoreService } from '../../domain/services/knowledge-vector-store.service';
import { LocalEmbeddingProviderService } from '../../domain/services/local-embedding-provider.service';
import { AddKnowledgeSourceUseCase } from '../../domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeArtifactUseCase } from '../../domain/use-cases/create-knowledge-artifact.use-case';
import { CreateKnowledgeLabUseCase } from '../../domain/use-cases/create-knowledge-lab.use-case';
import { CreateKnowledgeNoteUseCase } from '../../domain/use-cases/create-knowledge-note.use-case';
import { DeleteKnowledgeLabUseCase } from '../../domain/use-cases/delete-knowledge-lab.use-case';
import { IncorporateDerivedKnowledgeUseCase } from '../../domain/use-cases/incorporate-derived-knowledge.use-case';
import { IngestProjectHistoryUseCase } from '../../domain/use-cases/ingest-project-history.use-case';
import { ProcessKnowledgeSourceUseCase } from '../../domain/use-cases/process-knowledge-source.use-case';
import { QueryKnowledgeLabByIdUseCase } from '../../domain/use-cases/query-knowledge-lab-by-id.use-case';
import { QueryKnowledgeLabsUseCase } from '../../domain/use-cases/query-knowledge-labs.use-case';
import { RemoveKnowledgeSourceUseCase } from '../../domain/use-cases/remove-knowledge-source.use-case';
import { SearchKnowledgeUseCase } from '../../domain/use-cases/search-knowledge.use-case';
import { UpdateKnowledgeLabUseCase } from '../../domain/use-cases/update-knowledge-lab.use-case';
import { UpdateKnowledgeNoteUseCase } from '../../domain/use-cases/update-knowledge-note.use-case';
import {
  type AddSourceInput,
  AddSourceSchema,
  ArtifactListResponseSchema,
  type ArtifactResponse,
  ArtifactResponseSchema,
  ChunkListResponseSchema,
  type ChunkResponse,
  type CreateArtifactInput,
  CreateArtifactSchema,
  type CreateLabInput,
  CreateLabSchema,
  type CreateNoteInput,
  CreateNoteSchema,
  DeleteArtifactSchema,
  DeleteLabSchema,
  DeleteNoteSchema,
  EmbeddingSettingsResponseSchema,
  EmbeddingTestResponseSchema,
  IncorporateDerivedResponseSchema,
  IncorporateDerivedSchema,
  IngestionJobPageResponseSchema,
  IngestProjectHistoryResponseSchema,
  IngestProjectHistorySchema,
  KnowledgeGraphResponseSchema,
  KnowledgePageInputSchema,
  type LabDetailResponse,
  LabDetailResponseSchema,
  LabListResponseSchema,
  LabResponseSchema,
  NoteListResponseSchema,
  type NoteResponse,
  NoteResponseSchema,
  PendingIngestionResponseSchema,
  ProcessSourceSchema,
  ProjectIndexStatusInputSchema,
  ProjectIndexStatusResponseSchema,
  QueryArtifactsSchema,
  QueryKnowledgeGraphSchema,
  QueryLabByIdSchema,
  QueryLabsSchema,
  QueryNotesSchema,
  QueryPendingIngestionSchema,
  QuerySourcesSchema,
  ReindexProjectIndexSchema,
  RemoveSourceSchema,
  RetrieveKnowledgeResponseSchema,
  RetrieveKnowledgeSchema,
  type SearchKnowledgeInput,
  SearchKnowledgeSchema,
  SearchProjectIndexSchema,
  SourceListResponseSchema,
  SourceResponseSchema,
  SourceVersionPageResponseSchema,
  TestEmbeddingConnectionSchema,
  toArtifactResponse,
  toChunkResponse,
  toLabDetailResponse,
  toLabResponse,
  toNoteResponse,
  toSourceResponse,
  UpdateArtifactSchema,
  UpdateEmbeddingSettingsSchema,
  type UpdateLabInput,
  UpdateLabSchema,
  type UpdateNoteInput,
  UpdateNoteSchema,
  UpdateProjectIndexSettingsSchema,
} from '../dtos/knowledge-labs.dto';

@Router({ alias: 'knowledgeLabsRouter' })
export class KnowledgeLabsRouter {
  constructor(
    @InjectPinoLogger(KnowledgeLabsRouter.name) readonly _logger: PinoLogger,
    private readonly queryLabsUseCase: QueryKnowledgeLabsUseCase,
    private readonly queryLabByIdUseCase: QueryKnowledgeLabByIdUseCase,
    private readonly createLabUseCase: CreateKnowledgeLabUseCase,
    private readonly updateLabUseCase: UpdateKnowledgeLabUseCase,
    private readonly deleteLabUseCase: DeleteKnowledgeLabUseCase,
    private readonly addSourceUseCase: AddKnowledgeSourceUseCase,
    private readonly removeSourceUseCase: RemoveKnowledgeSourceUseCase,
    private readonly processSourceUseCase: ProcessKnowledgeSourceUseCase,
    private readonly searchKnowledgeUseCase: SearchKnowledgeUseCase,
    private readonly createNoteUseCase: CreateKnowledgeNoteUseCase,
    private readonly updateNoteUseCase: UpdateKnowledgeNoteUseCase,
    private readonly createArtifactUseCase: CreateKnowledgeArtifactUseCase,
    private readonly artifactRepository: KnowledgeArtifactRepository,
    private readonly noteRepository: KnowledgeNoteRepository,
    private readonly sourceRepository: KnowledgeSourceRepository,
    private readonly incorporateDerivedUseCase: IncorporateDerivedKnowledgeUseCase,
    private readonly ingestProjectHistoryUseCase: IngestProjectHistoryUseCase,
    private readonly retrievalService: KnowledgeRetrievalService,
    private readonly graphService: KnowledgeGraphService,
    private readonly accessPolicy: KnowledgeAccessPolicyService,
    @InjectRepository(KnowledgeSourceVersionEntity)
    private readonly versionRepository: Repository<KnowledgeSourceVersionEntity>,
    @InjectRepository(KnowledgeIngestionJobEntity)
    private readonly jobRepository: Repository<KnowledgeIngestionJobEntity>,
    private readonly embeddingsService: LocalEmbeddingProviderService,
    private readonly vectorStore: KnowledgeVectorStoreService,
    private readonly reconciliationService: KnowledgeReconciliationService,
    private readonly userSettingsRepository: UserSettingsRepository,
    private readonly getOrCreateUserSettings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly ensureDefaultLab: EnsureProjectDefaultKnowledgeLabService,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  @Query({ input: QueryLabsSchema, output: LabListResponseSchema })
  async queryLabs(@Input() data: { projectId: UUID }) {
    const labs = await this.queryLabsUseCase.execute(data.projectId);
    return labs.map(toLabResponse);
  }

  @Query({ input: QueryLabByIdSchema, output: LabDetailResponseSchema })
  async queryLabById(@Input() data: { id: UUID; projectId: UUID }): Promise<LabDetailResponse> {
    await this.accessPolicy.assertLabInProject(data.id, data.projectId).catch(throwDomainError);
    const lab = await this.queryLabByIdUseCase.execute(data.id);
    return toLabDetailResponse(lab);
  }

  @Mutation({ input: CreateLabSchema, output: LabResponseSchema })
  async createLab(@Input() data: CreateLabInput) {
    const lab = await this.createLabUseCase.execute(data).catch(throwDomainError);
    return toLabResponse(lab);
  }

  @Mutation({ input: UpdateLabSchema, output: LabResponseSchema })
  async updateLab(@Input() data: UpdateLabInput) {
    await this.accessPolicy.assertLabInProject(data.id, data.projectId).catch(throwDomainError);
    const { id, projectId: _projectId, ...rest } = data;
    const lab = await this.updateLabUseCase.execute(id, rest).catch(throwDomainError);
    return toLabResponse(lab);
  }

  @Mutation({ input: DeleteLabSchema, output: LabResponseSchema })
  async deleteLab(@Input() data: { id: UUID; projectId: UUID }) {
    await this.accessPolicy.assertLabInProject(data.id, data.projectId).catch(throwDomainError);
    const lab = await this.deleteLabUseCase.execute(data.id);
    return toLabResponse(lab);
  }

  @Query({ input: QuerySourcesSchema, output: SourceListResponseSchema })
  async querySources(@Input() data: { labId: UUID; projectId: UUID }) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const sources = await this.sourceRepository.findByLabId(data.labId);
    return sources.map(toSourceResponse);
  }

  @Mutation({ input: AddSourceSchema, output: SourceResponseSchema })
  async addSource(@Input() data: AddSourceInput) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const { projectId: _projectId, ...input } = data;
    const source = await this.addSourceUseCase.execute(input);
    return toSourceResponse(source);
  }

  @Mutation({ input: RemoveSourceSchema, output: SourceResponseSchema })
  async removeSource(@Input() data: { id: UUID; projectId: UUID }) {
    const existing = await this.sourceRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(existing.labId, data.projectId).catch(throwDomainError);
    const source = await this.removeSourceUseCase.execute(data.id);
    return toSourceResponse(source);
  }

  @Mutation({ input: ProcessSourceSchema, output: SourceResponseSchema })
  async processSource(@Input() data: { id: UUID; projectId: UUID }) {
    const existing = await this.sourceRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(existing.labId, data.projectId).catch(throwDomainError);
    await this.processSourceUseCase.execute(data.id);
    const source = await this.sourceRepository.findById(data.id);
    return toSourceResponse(source);
  }

  @Query({ input: KnowledgePageInputSchema, output: SourceVersionPageResponseSchema })
  async querySourceVersions(@Input() data: { projectId: UUID; labId: UUID; sourceId?: UUID; cursor?: string; limit: number }) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    if (data.sourceId) {
      const source = await this.sourceRepository.findById(data.sourceId);
      if (source.labId !== data.labId) throw new Error('Source does not belong to the requested Knowledge Lab');
    }
    const items = await this.versionRepository.find({
      where: {
        ...(data.sourceId ? { sourceId: data.sourceId } : {}),
        ...(data.cursor ? { createdAt: LessThan(new Date(data.cursor)) } : {}),
        source: { labId: data.labId },
      },
      relations: ['source'],
      order: { createdAt: 'DESC' },
      take: data.limit + 1,
    });
    const page = items.slice(0, data.limit);
    return {
      items: page.map((version) => ({
        id: version.id,
        sourceId: version.sourceId,
        previousVersionId: version.previousVersionId ?? null,
        status: version.status,
        contentHash: version.contentHash,
        parser: version.parser,
        parserVersion: version.parserVersion,
        metadata: version.metadata ?? null,
        errorMessage: version.errorMessage ?? null,
        createdBy: version.createdBy ?? null,
        createdAt: version.createdAt.toISOString(),
      })),
      nextCursor: items.length > data.limit ? (page.at(-1)?.createdAt.toISOString() ?? null) : null,
    };
  }

  @Query({ input: KnowledgePageInputSchema, output: IngestionJobPageResponseSchema })
  async queryIngestionJobs(@Input() data: { projectId: UUID; labId: UUID; sourceId?: UUID; cursor?: string; limit: number }) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const items = await this.jobRepository.find({
      where: {
        projectId: data.projectId,
        labId: data.labId,
        ...(data.sourceId ? { sourceId: data.sourceId } : {}),
        ...(data.cursor ? { createdAt: LessThan(new Date(data.cursor)) } : {}),
      },
      order: { createdAt: 'DESC' },
      take: data.limit + 1,
    });
    const page = items.slice(0, data.limit);
    return {
      items: page.map((job) => ({
        id: job.id,
        projectId: job.projectId,
        labId: job.labId,
        sourceId: job.sourceId,
        sourceVersionId: job.sourceVersionId ?? null,
        status: job.status,
        stage: job.stage,
        attempt: job.attempt,
        progress: job.progress,
        nextAttemptAt: job.nextAttemptAt?.toISOString() ?? null,
        errorMessage: job.errorMessage ?? null,
        createdAt: job.createdAt.toISOString(),
        updatedAt: job.updatedAt.toISOString(),
      })),
      nextCursor: items.length > data.limit ? (page.at(-1)?.createdAt.toISOString() ?? null) : null,
    };
  }

  @Query({ input: SearchKnowledgeSchema, output: ChunkListResponseSchema })
  async searchKnowledge(@Input() data: SearchKnowledgeInput): Promise<ChunkResponse[]> {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const { projectId: _projectId, ...input } = data;
    const chunks = await this.searchKnowledgeUseCase.execute(input);
    return chunks.map(toChunkResponse);
  }

  @Query({ input: RetrieveKnowledgeSchema, output: RetrieveKnowledgeResponseSchema })
  async retrieveKnowledge(@Input() data: { projectId: UUID; labId: UUID; query: string; limit?: number }) {
    return this.retrievalService.retrieveForLab(data);
  }

  @Query({ input: QueryNotesSchema, output: NoteListResponseSchema })
  async queryNotes(@Input() data: { labId: UUID; projectId: UUID; status?: string }) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const notes = await this.noteRepository.findByLabId(data.labId, { status: data.status });
    return notes.map(toNoteResponse);
  }

  @Mutation({ input: CreateNoteSchema, output: NoteResponseSchema })
  async createNote(@Input() data: CreateNoteInput): Promise<NoteResponse> {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const { projectId: _projectId, ...input } = data;
    const note = await this.createNoteUseCase.execute(input);
    return toNoteResponse(note);
  }

  @Mutation({ input: UpdateNoteSchema, output: NoteResponseSchema })
  async updateNote(@Input() data: UpdateNoteInput): Promise<NoteResponse> {
    const existing = await this.noteRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(existing.labId, data.projectId).catch(throwDomainError);
    const { id, projectId: _projectId, ...rest } = data;
    const note = await this.updateNoteUseCase.execute(id, rest);
    return toNoteResponse(note);
  }

  @Mutation({ input: DeleteNoteSchema, output: NoteResponseSchema })
  async deleteNote(@Input() data: { id: UUID; projectId: UUID }): Promise<NoteResponse> {
    const note = await this.noteRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(note.labId, data.projectId).catch(throwDomainError);
    const response = toNoteResponse(note);
    await this.noteRepository.delete(data.id);
    return response;
  }

  @Query({ input: QueryArtifactsSchema, output: ArtifactListResponseSchema })
  async queryArtifacts(@Input() data: { labId: UUID; projectId: UUID }) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const artifacts = await this.artifactRepository.findByLabId(data.labId);
    return artifacts.map(toArtifactResponse);
  }

  @Mutation({ input: CreateArtifactSchema, output: ArtifactResponseSchema })
  async createArtifact(@Input() data: CreateArtifactInput): Promise<ArtifactResponse> {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    const { projectId: _projectId, ...input } = data;
    const artifact = await this.createArtifactUseCase.execute(input);
    return toArtifactResponse(artifact);
  }

  @Mutation({ input: UpdateArtifactSchema, output: ArtifactResponseSchema })
  async updateArtifact(@Input() data: { id: UUID; projectId: UUID; title?: string; content?: string; status?: 'draft' | 'published' }) {
    const existing = await this.artifactRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(existing.labId, data.projectId).catch(throwDomainError);
    const { id, projectId: _projectId, ...changes } = data;
    return toArtifactResponse(await this.artifactRepository.update(id, changes));
  }

  @Mutation({ input: DeleteArtifactSchema, output: ArtifactResponseSchema })
  async deleteArtifact(@Input() data: { id: UUID; projectId: UUID }): Promise<ArtifactResponse> {
    const artifact = await this.artifactRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(artifact.labId, data.projectId).catch(throwDomainError);
    const response = toArtifactResponse(artifact);
    await this.artifactRepository.delete(data.id);
    return response;
  }

  @Mutation({ input: IncorporateDerivedSchema, output: IncorporateDerivedResponseSchema })
  async incorporateDerived(@Input() data: { id: UUID; projectId: UUID; kind: 'note' | 'artifact'; createdBy?: string }) {
    const derived = data.kind === 'note' ? await this.noteRepository.findById(data.id) : await this.artifactRepository.findById(data.id);
    await this.accessPolicy.assertLabInProject(derived.labId, data.projectId).catch(throwDomainError);
    const { projectId: _projectId, ...input } = data;
    return this.incorporateDerivedUseCase.execute(input);
  }

  @Query({ input: QueryPendingIngestionSchema, output: PendingIngestionResponseSchema })
  async queryPendingIngestion(@Input() data: { projectId: UUID }) {
    return this.ingestProjectHistoryUseCase.listPending(data.projectId).catch(throwDomainError);
  }

  @Mutation({ input: IngestProjectHistorySchema, output: IngestProjectHistoryResponseSchema })
  async ingestProjectHistory(
    @Input() data: { projectId: UUID; origins?: Array<'dotagents' | 'conversation' | 'task' | 'memory' | 'chronicle'>; forceReprocessStale?: boolean },
  ) {
    return this.ingestProjectHistoryUseCase
      .execute({ projectId: data.projectId, origins: data.origins, forceReprocessStale: data.forceReprocessStale })
      .catch(throwDomainError);
  }

  @Query({ input: ProjectIndexStatusInputSchema, output: ProjectIndexStatusResponseSchema })
  async getProjectIndexStatus(@Input() data: { projectId: UUID }) {
    return this.ingestProjectHistoryUseCase.getStatus(data.projectId).catch(throwDomainError);
  }

  @Mutation({ input: UpdateProjectIndexSettingsSchema, output: ProjectIndexStatusResponseSchema })
  async updateProjectIndexSettings(@Input() data: { projectId: UUID; enabled?: boolean; autoIngestConversations?: boolean }) {
    const labId = await this.ensureDefaultLab.ensureForProject(data.projectId);
    const patch: { status?: 'active' | 'archived'; autoIngestConversations?: boolean } = {};
    if (data.enabled !== undefined) patch.status = data.enabled ? 'active' : 'archived';
    if (data.autoIngestConversations !== undefined) patch.autoIngestConversations = data.autoIngestConversations;
    if (Object.keys(patch).length > 0) {
      await this.labRepository.update(labId, patch).catch(throwDomainError);
    }
    return this.ingestProjectHistoryUseCase.getStatus(data.projectId).catch(throwDomainError);
  }

  @Mutation({ input: ReindexProjectIndexSchema, output: IngestProjectHistoryResponseSchema })
  async reindexProjectIndex(@Input() data: { projectId: UUID; origins?: Array<'dotagents' | 'conversation' | 'task' | 'memory' | 'chronicle'> }) {
    return this.ingestProjectHistoryUseCase.execute({ projectId: data.projectId, origins: data.origins, forceReprocessStale: true }).catch(throwDomainError);
  }

  @Query({ input: SearchProjectIndexSchema, output: RetrieveKnowledgeResponseSchema })
  async searchProjectIndex(@Input() data: { projectId: UUID; query: string; limit?: number }) {
    const labId = await this.ensureDefaultLab.findDefaultLabId(data.projectId);
    if (!labId) {
      return {
        policyVersion: 'knowledge-v2' as const,
        query: data.query,
        labIds: [],
        degradedMode: 'lexical' as const,
        lexicalMode: 'none' as const,
        citations: [],
      };
    }
    return this.retrievalService.retrieveForLab({ projectId: data.projectId, labId, query: data.query, limit: data.limit });
  }

  @Query({ input: QueryKnowledgeGraphSchema, output: KnowledgeGraphResponseSchema })
  async queryKnowledgeGraph(@Input() data: { projectId: UUID; labId: UUID }) {
    await this.accessPolicy.assertLabInProject(data.labId, data.projectId).catch(throwDomainError);
    return this.graphService.getGraph(data.labId);
  }

  @Query({ output: EmbeddingSettingsResponseSchema })
  async getEmbeddingSettings() {
    const [effective, vectorStore] = await Promise.all([this.embeddingsService.getEffectiveConfig(), this.vectorStore.getConfig().catch(() => null)]);
    return {
      modelId: effective.modelId,
      model: effective.model,
      providerId: effective.providerId,
      providerName: effective.providerName,
      credentialId: effective.credentialId,
      backend: effective.backend,
      vectorStore,
    };
  }

  @Mutation({ input: UpdateEmbeddingSettingsSchema, output: EmbeddingSettingsResponseSchema })
  async updateEmbeddingSettings(@Input() data: { modelId: string | null; credentialId?: string | null }) {
    const settings = await this.getOrCreateUserSettings.execute();
    if (!settings) throw new Error('User settings unavailable');
    if (data.modelId) {
      const candidate = await this.embeddingsService.getEffectiveConfig({ modelId: data.modelId, credentialId: data.credentialId ?? null });
      if (!candidate.model) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Selecione um modelo válido da categoria Embeddings em Console › Models.' });
      }
    }
    await this.userSettingsRepository.updateSettings(settings.id, {
      embeddingModelId: data.modelId,
      embeddingCredentialId: data.modelId ? data.credentialId?.trim() || null : null,
    });
    const reconciled = await this.reconciliationService.reconcileVectorStore();
    const [effective, vectorStore] = await Promise.all([this.embeddingsService.getEffectiveConfig(), this.vectorStore.getConfig().catch(() => null)]);
    return {
      modelId: effective.modelId,
      model: effective.model,
      providerId: effective.providerId,
      providerName: effective.providerName,
      credentialId: effective.credentialId,
      backend: effective.backend,
      vectorStore,
      reprocessedRequired: reconciled.changed,
    };
  }

  @Mutation({ input: TestEmbeddingConnectionSchema, output: EmbeddingTestResponseSchema })
  async testEmbeddingConnection(@Input() data?: { modelId?: string | null; credentialId?: string | null }) {
    return this.embeddingsService.testConnection(data);
  }
}
