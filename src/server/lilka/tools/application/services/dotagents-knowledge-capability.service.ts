import { Injectable, Optional } from '@nestjs/common';
import { KnowledgeArtifactRepository } from '@/server/lilka/knowledge-labs/domain/repositories/knowledge-artifact.repository';
import { KnowledgeNoteRepository } from '@/server/lilka/knowledge-labs/domain/repositories/knowledge-note.repository';
import { EnsureProjectDefaultKnowledgeLabService } from '@/server/lilka/knowledge-labs/domain/services/ensure-project-default-knowledge-lab.service';
import { KnowledgeAccessPolicyService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-access-policy.service';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { AddKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeArtifactUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/create-knowledge-artifact.use-case';
import { CreateKnowledgeNoteUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/create-knowledge-note.use-case';
import { QueryKnowledgeLabByIdUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/query-knowledge-lab-by-id.use-case';
import { QueryKnowledgeLabsUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/query-knowledge-labs.use-case';
import { SearchKnowledgeUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/search-knowledge.use-case';
import { SearchKnowledgeSchema } from '@/server/lilka/knowledge-labs/inbound/dtos/knowledge-labs.dto';
import { KnowledgeArtifactType } from '@/server/shared/enums/knowledge-labs/knowledge-artifact-type.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

/** `knowledge` capability: project knowledge labs, search, notes, artifacts and sources. */
@Injectable()
export class DotAgentsKnowledgeCapabilityService {
  constructor(
    private readonly queryLabs: QueryKnowledgeLabsUseCase,
    private readonly queryLabById: QueryKnowledgeLabByIdUseCase,
    private readonly searchKnowledge: SearchKnowledgeUseCase,
    private readonly createNote: CreateKnowledgeNoteUseCase,
    private readonly createArtifact: CreateKnowledgeArtifactUseCase,
    private readonly addSource: AddKnowledgeSourceUseCase,
    private readonly noteRepository: KnowledgeNoteRepository,
    private readonly artifactRepository: KnowledgeArtifactRepository,
    private readonly accessPolicy: KnowledgeAccessPolicyService,
    @Optional() private readonly retrievalService?: KnowledgeRetrievalService,
    @Optional() private readonly ensureDefaultLab?: EnsureProjectDefaultKnowledgeLabService,
  ) {}

  build(): Record<string, unknown> {
    return {
      searchProject: (projectId: string, query: string) => this.searchProject(projectId, query),
      queryLabs: (projectId: string) => this.listLabs(projectId),
      search: (input: Record<string, unknown>, projectId: string) => this.search(input, projectId),
      readSource: (labId: string, projectId: string) => this.readSource(labId, projectId),
      proposeNote: (input: Record<string, unknown>, projectId: string) => this.proposeNote(input, projectId),
      generateArtifact: (input: Record<string, unknown>, projectId: string) => this.generateArtifact(input, projectId),
      queryNotes: (labId: string, projectId: string, status?: string) => this.queryNotes(labId, projectId, status),
      queryArtifacts: (labId: string, projectId: string) => this.queryArtifacts(labId, projectId),
      addSource: (input: Record<string, unknown>, projectId: string) => this.addSourceToLab(input, projectId),
    };
  }

  private async searchProject(projectId: string, query: string) {
    const labs = await this.queryLabs.execute(projectId as UUID);
    const defaultLabId = this.ensureDefaultLab ? await this.ensureDefaultLab.findDefaultLabId(projectId as UUID) : null;
    const labIds = labs.filter((item) => item.status === 'active').map((item) => item.id);
    if (defaultLabId) labIds.push(defaultLabId);

    if (this.retrievalService) {
      const retrieved = await this.retrievalService.retrieveForLabs(labIds, query, 20);
      const results = retrieved.citations.map((citation) => ({
        id: citation.chunkId,
        sourceId: citation.sourceId,
        sourceTitle: citation.sourceTitle,
        content: citation.content,
        labId: citation.labId,
        score: Number(citation.score.toFixed(4)),
        isProjectIndex: Boolean(defaultLabId && citation.labId === defaultLabId),
      }));
      return { results, count: results.length, degradedMode: retrieved.degradedMode };
    }

    const fallbackResults: Array<{ id: UUID; sourceId: UUID; content: string; heading?: string | null; labId: UUID }> = [];
    for (const labId of labIds) {
      const chunks = await this.searchKnowledge.execute({ labId, query, limit: 20 });
      fallbackResults.push(...chunks.map(({ id, sourceId, content, heading }) => ({ id, sourceId, content, heading, labId })));
      if (fallbackResults.length >= 50) break;
    }
    return { results: fallbackResults.slice(0, 50), count: Math.min(fallbackResults.length, 50), degradedMode: 'lexical' as const };
  }

  private async listLabs(projectId: string) {
    const labs = await this.queryLabs.execute(projectId as UUID);
    return {
      success: true,
      entity: 'knowledge_labs',
      action: 'listed',
      count: labs.length,
      labs: labs.map((lab) => ({
        id: lab.id,
        name: lab.name,
        description: lab.description,
        status: lab.status,
        sourceCount: lab.sources?.length ?? 0,
        tags: lab.tags,
      })),
    };
  }

  private async search(input: Record<string, unknown>, projectId: string) {
    const parsed = SearchKnowledgeSchema.parse({ ...input, projectId });
    await this.accessPolicy.assertLabInProject(parsed.labId, parsed.projectId);
    const chunks = await this.searchKnowledge.execute({
      labId: parsed.labId,
      query: parsed.query,
      limit: parsed.limit,
      chunkTypes: parsed.chunkTypes,
    });
    return {
      success: true,
      entity: 'knowledge_chunks',
      action: 'searched',
      count: chunks.length,
      results: chunks.map((chunk) => ({
        id: chunk.id,
        chunkType: chunk.chunkType,
        content: chunk.content,
        heading: chunk.heading,
        sourceId: chunk.sourceId,
        position: chunk.position,
        entities: chunk.entities,
      })),
    };
  }

  private async readSource(labId: string, projectId: string) {
    await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
    const lab = await this.queryLabById.execute(labId as UUID);
    return {
      success: true,
      entity: 'knowledge_lab',
      action: 'read',
      id: lab.id,
      name: lab.name,
      description: lab.description,
      tags: lab.tags,
      status: lab.status,
      sources: (lab.sources ?? []).map((source) => ({
        id: source.id,
        name: source.name,
        sourceType: source.sourceType,
        status: source.status,
        chunkCount: source.chunkCount,
        uri: source.uri,
      })),
      artifactCount: lab.artifacts?.length ?? 0,
    };
  }

  private async proposeNote(input: Record<string, unknown>, projectId: string) {
    const labId = String(input.labId ?? '');
    await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
    const note = await this.createNote.execute({
      labId: labId as UUID,
      title: String(input.title ?? ''),
      content: String(input.content ?? ''),
      sourceIds: (Array.isArray(input.sourceIds) ? input.sourceIds : []) as UUID[],
      tags: Array.isArray(input.tags) ? input.tags.map(String) : [],
      proposedBy: typeof input.proposedBy === 'string' ? input.proposedBy : 'agent',
    });
    return { success: true, entity: 'knowledge_note', action: 'proposed', id: note.id, name: note.title, status: note.status };
  }

  private async generateArtifact(input: Record<string, unknown>, projectId: string) {
    const labId = String(input.labId ?? '');
    await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
    const artifact = await this.createArtifact.execute({
      labId: labId as UUID,
      artifactType: input.artifactType as KnowledgeArtifactType,
      title: String(input.title ?? ''),
      content: String(input.content ?? ''),
      sourceIds: (Array.isArray(input.sourceIds) ? input.sourceIds : []) as UUID[],
      citations: Array.isArray(input.citations) ? input.citations.map(String) : [],
      createdBy: typeof input.createdBy === 'string' ? input.createdBy : 'agent',
    });
    return {
      success: true,
      entity: 'knowledge_artifact',
      action: 'generated',
      id: artifact.id,
      name: artifact.title,
      artifactType: artifact.artifactType,
      status: artifact.status,
    };
  }

  private async queryNotes(labId: string, projectId: string, status?: string) {
    await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
    const notes = await this.noteRepository.findByLabId(labId as UUID, { status });
    return {
      success: true,
      entity: 'knowledge_notes',
      action: 'listed',
      count: notes.length,
      notes: notes.map((note) => ({
        id: note.id,
        title: note.title,
        content: note.content.slice(0, 200),
        status: note.status,
        proposedBy: note.proposedBy,
        tags: note.tags,
      })),
    };
  }

  private async queryArtifacts(labId: string, projectId: string) {
    await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
    const artifacts = await this.artifactRepository.findByLabId(labId as UUID);
    return {
      success: true,
      entity: 'knowledge_artifacts',
      action: 'listed',
      count: artifacts.length,
      artifacts: artifacts.map((artifact) => ({
        id: artifact.id,
        title: artifact.title,
        artifactType: artifact.artifactType,
        status: artifact.status,
        createdBy: artifact.createdBy,
        citations: artifact.citations,
      })),
    };
  }

  private async addSourceToLab(input: Record<string, unknown>, projectId: string) {
    const labId = String(input.labId ?? '');
    await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
    const source = await this.addSource.execute({
      labId: labId as UUID,
      sourceType: input.sourceType as KnowledgeSourceType,
      name: String(input.name ?? ''),
      uri: typeof input.uri === 'string' ? input.uri : null,
      content: typeof input.content === 'string' ? input.content : null,
      mimeType: typeof input.mimeType === 'string' ? input.mimeType : null,
      metadata: input.metadata && typeof input.metadata === 'object' ? (input.metadata as Record<string, unknown>) : null,
    });
    return {
      success: true,
      entity: 'knowledge_source',
      action: 'added',
      id: source.id,
      name: source.name,
      sourceType: source.sourceType,
      status: source.status,
    };
  }
}
