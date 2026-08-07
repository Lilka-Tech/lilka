import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeArtifactRepository } from '../../domain/repositories/knowledge-artifact.repository';
import { KnowledgeNoteRepository } from '../../domain/repositories/knowledge-note.repository';
import { KnowledgeSourceRepository } from '../../domain/repositories/knowledge-source.repository';
import { AddKnowledgeSourceUseCase } from '../../domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeArtifactUseCase } from '../../domain/use-cases/create-knowledge-artifact.use-case';
import { CreateKnowledgeLabUseCase } from '../../domain/use-cases/create-knowledge-lab.use-case';
import { CreateKnowledgeNoteUseCase } from '../../domain/use-cases/create-knowledge-note.use-case';
import { DeleteKnowledgeLabUseCase } from '../../domain/use-cases/delete-knowledge-lab.use-case';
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
  type LabDetailResponse,
  LabDetailResponseSchema,
  LabListResponseSchema,
  LabResponseSchema,
  NoteListResponseSchema,
  type NoteResponse,
  NoteResponseSchema,
  ProcessSourceSchema,
  QueryArtifactsSchema,
  QueryLabByIdSchema,
  QueryLabsSchema,
  QueryNotesSchema,
  QuerySourcesSchema,
  RemoveSourceSchema,
  type SearchKnowledgeInput,
  SearchKnowledgeSchema,
  SourceListResponseSchema,
  SourceResponseSchema,
  toArtifactResponse,
  toChunkResponse,
  toLabDetailResponse,
  toLabResponse,
  toNoteResponse,
  toSourceResponse,
  type UpdateLabInput,
  UpdateLabSchema,
  type UpdateNoteInput,
  UpdateNoteSchema,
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
  ) {}

  @Query({ input: QueryLabsSchema, output: LabListResponseSchema })
  async queryLabs(@Input() data?: { projectId?: UUID | null }) {
    const labs = await this.queryLabsUseCase.execute(data?.projectId ?? null);
    return labs.map(toLabResponse);
  }

  @Query({ input: QueryLabByIdSchema, output: LabDetailResponseSchema })
  async queryLabById(@Input() data: { id: UUID }): Promise<LabDetailResponse> {
    const lab = await this.queryLabByIdUseCase.execute(data.id);
    return toLabDetailResponse(lab);
  }

  @Mutation({ input: CreateLabSchema, output: LabResponseSchema })
  async createLab(@Input() data: CreateLabInput) {
    const lab = await this.createLabUseCase.execute(data);
    return toLabResponse(lab);
  }

  @Mutation({ input: UpdateLabSchema, output: LabResponseSchema })
  async updateLab(@Input() data: UpdateLabInput) {
    const { id, ...rest } = data;
    const lab = await this.updateLabUseCase.execute(id, rest);
    return toLabResponse(lab);
  }

  @Mutation({ input: DeleteLabSchema, output: LabResponseSchema })
  async deleteLab(@Input() data: { id: UUID }) {
    const lab = await this.deleteLabUseCase.execute(data.id);
    return toLabResponse(lab);
  }

  @Query({ input: QuerySourcesSchema, output: SourceListResponseSchema })
  async querySources(@Input() data: { labId: UUID }) {
    const sources = await this.sourceRepository.findByLabId(data.labId);
    return sources.map(toSourceResponse);
  }

  @Mutation({ input: AddSourceSchema, output: SourceResponseSchema })
  async addSource(@Input() data: AddSourceInput) {
    const source = await this.addSourceUseCase.execute(data);
    return toSourceResponse(source);
  }

  @Mutation({ input: RemoveSourceSchema, output: SourceResponseSchema })
  async removeSource(@Input() data: { id: UUID }) {
    const source = await this.removeSourceUseCase.execute(data.id);
    return toSourceResponse(source);
  }

  @Mutation({ input: ProcessSourceSchema, output: SourceResponseSchema })
  async processSource(@Input() data: { id: UUID }) {
    await this.processSourceUseCase.execute(data.id);
    const source = await this.sourceRepository.findById(data.id);
    return toSourceResponse(source);
  }

  @Query({ input: SearchKnowledgeSchema, output: ChunkListResponseSchema })
  async searchKnowledge(@Input() data: SearchKnowledgeInput): Promise<ChunkResponse[]> {
    const chunks = await this.searchKnowledgeUseCase.execute(data);
    return chunks.map(toChunkResponse);
  }

  @Query({ input: QueryNotesSchema, output: NoteListResponseSchema })
  async queryNotes(@Input() data: { labId: UUID; status?: string }) {
    const notes = await this.noteRepository.findByLabId(data.labId, { status: data.status });
    return notes.map(toNoteResponse);
  }

  @Mutation({ input: CreateNoteSchema, output: NoteResponseSchema })
  async createNote(@Input() data: CreateNoteInput): Promise<NoteResponse> {
    const note = await this.createNoteUseCase.execute(data);
    return toNoteResponse(note);
  }

  @Mutation({ input: UpdateNoteSchema, output: NoteResponseSchema })
  async updateNote(@Input() data: UpdateNoteInput): Promise<NoteResponse> {
    const { id, ...rest } = data;
    const note = await this.updateNoteUseCase.execute(id, rest);
    return toNoteResponse(note);
  }

  @Mutation({ input: DeleteNoteSchema, output: NoteResponseSchema })
  async deleteNote(@Input() data: { id: UUID }): Promise<NoteResponse> {
    const note = await this.noteRepository.findById(data.id);
    const response = toNoteResponse(note);
    await this.noteRepository.delete(data.id);
    return response;
  }

  @Query({ input: QueryArtifactsSchema, output: ArtifactListResponseSchema })
  async queryArtifacts(@Input() data: { labId: UUID }) {
    const artifacts = await this.artifactRepository.findByLabId(data.labId);
    return artifacts.map(toArtifactResponse);
  }

  @Mutation({ input: CreateArtifactSchema, output: ArtifactResponseSchema })
  async createArtifact(@Input() data: CreateArtifactInput): Promise<ArtifactResponse> {
    const artifact = await this.createArtifactUseCase.execute(data);
    return toArtifactResponse(artifact);
  }

  @Mutation({ input: DeleteArtifactSchema, output: ArtifactResponseSchema })
  async deleteArtifact(@Input() data: { id: UUID }): Promise<ArtifactResponse> {
    const artifact = await this.artifactRepository.findById(data.id);
    const response = toArtifactResponse(artifact);
    await this.artifactRepository.delete(data.id);
    return response;
  }
}
