import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { KnowledgeArtifactRepository } from '@/server/lilka/knowledge-labs/domain/repositories/knowledge-artifact.repository';
import { KnowledgeNoteRepository } from '@/server/lilka/knowledge-labs/domain/repositories/knowledge-note.repository';
import { KnowledgeAccessPolicyService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-access-policy.service';
import { AddKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeArtifactUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/create-knowledge-artifact.use-case';
import { CreateKnowledgeNoteUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/create-knowledge-note.use-case';
import { QueryKnowledgeLabByIdUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/query-knowledge-lab-by-id.use-case';
import { QueryKnowledgeLabsUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/query-knowledge-labs.use-case';
import { SearchKnowledgeUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/search-knowledge.use-case';
import { SearchKnowledgeSchema } from '@/server/lilka/knowledge-labs/inbound/dtos/knowledge-labs.dto';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { KnowledgeArtifactType } from '@/server/shared/enums/knowledge-labs/knowledge-artifact-type.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const KNOWLEDGE_LAB_WORKSPACE_TOOL_NAMES = [
  'search_project_knowledge',
  'query_knowledge_labs',
  'search_knowledge',
  'read_knowledge_source',
  'propose_knowledge_note',
  'generate_knowledge_artifact',
  'query_knowledge_notes',
  'query_knowledge_artifacts',
  'add_knowledge_source',
] as const;

@Injectable()
export class KnowledgeLabTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryLabsUseCase: QueryKnowledgeLabsUseCase,
    private readonly queryLabByIdUseCase: QueryKnowledgeLabByIdUseCase,
    private readonly searchKnowledgeUseCase: SearchKnowledgeUseCase,
    private readonly createNoteUseCase: CreateKnowledgeNoteUseCase,
    private readonly createArtifactUseCase: CreateKnowledgeArtifactUseCase,
    private readonly addSourceUseCase: AddKnowledgeSourceUseCase,
    private readonly noteRepository: KnowledgeNoteRepository,
    private readonly artifactRepository: KnowledgeArtifactRepository,
    private readonly accessPolicy: KnowledgeAccessPolicyService,
  ) {}

  registerAll(): void {
    const definitions: ToolDefinition[] = [
      {
        name: 'search_project_knowledge',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: true,
        description: 'Read relevant indexed guidance and source references from the active project knowledge labs using the user request.',
        parametersSchema: {
          'x-capability-kind': 'knowledge',
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            query: { type: 'string', minLength: 1, pattern: '\\S' },
          },
          required: ['query'],
          additionalProperties: false,
        },
        execute: async ({ projectId, query }: { projectId: UUID; query: string }) => {
          const labs = await this.queryLabsUseCase.execute(projectId);
          const results: Array<{
            id: UUID;
            sourceId: UUID;
            content: string;
            heading?: string | null;
            labId: UUID;
          }> = [];
          for (const lab of labs.filter((item) => item.status === 'active')) {
            const chunks = await this.searchKnowledgeUseCase.execute({
              labId: lab.id,
              query,
              limit: 20,
            });
            results.push(
              ...chunks.map(({ id, sourceId, content, heading }) => ({
                id,
                sourceId,
                content,
                heading,
                labId: lab.id,
              })),
            );
            if (results.length >= 50) break;
          }
          return {
            results: results.slice(0, 50),
            count: Math.min(results.length, 50),
          };
        },
      },
      {
        name: 'query_knowledge_labs',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all available Knowledge Labs in the workspace. ' +
          'Knowledge Labs are persistent knowledge environments containing sources, indexed chunks, notes, and artifacts. ' +
          'Use this to discover which labs exist and their contents before searching or contributing.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: {
              type: 'string',
              description: 'Active project ID. Knowledge Labs never cross project boundaries.',
            },
          },
          required: [],
        },
        execute: async ({ projectId }: { projectId?: string }) => {
          if (!projectId) throw new Error('projectId is required');
          const labs = await this.queryLabsUseCase.execute(projectId as UUID);
          return WorkspaceToolResultHelper.build('knowledge_labs', 'listed', {
            extra: {
              count: labs.length,
              labs: labs.map((lab) => ({
                id: lab.id,
                name: lab.name,
                description: lab.description,
                status: lab.status,
                sourceCount: lab.sources?.length ?? 0,
                tags: lab.tags,
              })),
            },
          });
        },
      },
      {
        name: 'search_knowledge',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Search for information within a Knowledge Lab using keyword-based search. ' +
          'Returns relevant content chunks from indexed sources. ' +
          'Use this to find specific information, answer questions, or gather context from the knowledge base. ' +
          'Always cite the source when using retrieved information.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab to search within.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
            query: {
              type: 'string',
              minLength: 1,
              pattern: '\\S',
              description: 'The search query — use descriptive keywords for best results.',
            },
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: 50,
              description: 'Maximum number of results to return (1-50). Defaults to 10.',
            },
            chunkTypes: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['text', 'code', 'heading', 'table', 'list', 'entity', 'relation'],
              },
              description: 'Filter results by chunk type.',
            },
          },
          required: ['labId', 'query'],
        },
        execute: async (input: { labId: string; projectId: string; query: string; limit?: number; chunkTypes?: string[] }) => {
          const parsed = SearchKnowledgeSchema.parse(input);
          await this.accessPolicy.assertLabInProject(parsed.labId, parsed.projectId);
          const chunks = await this.searchKnowledgeUseCase.execute({
            labId: parsed.labId,
            query: parsed.query,
            limit: parsed.limit,
            chunkTypes: parsed.chunkTypes,
          });
          return WorkspaceToolResultHelper.build('knowledge_chunks', 'searched', {
            extra: {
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
            },
          });
        },
      },
      {
        name: 'read_knowledge_source',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Read the full details of a Knowledge Lab including all its sources. ' +
          'Use this to understand the structure and contents of a lab before performing operations.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab to read.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
          },
          required: ['labId'],
        },
        execute: async ({ labId, projectId }: { labId: string; projectId: string }) => {
          await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
          const lab = await this.queryLabByIdUseCase.execute(labId as UUID);
          return WorkspaceToolResultHelper.build('knowledge_lab', 'read', {
            id: lab.id,
            name: lab.name,
            extra: {
              description: lab.description,
              tags: lab.tags,
              status: lab.status,
              sources: (lab.sources ?? []).map((s) => ({
                id: s.id,
                name: s.name,
                sourceType: s.sourceType,
                status: s.status,
                chunkCount: s.chunkCount,
                uri: s.uri,
              })),
              artifactCount: lab.artifacts?.length ?? 0,
            },
          });
        },
      },
      {
        name: 'propose_knowledge_note',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Propose a new knowledge note in a Knowledge Lab. ' +
          'Notes represent derived knowledge, insights, hypotheses, or summaries that agents have produced. ' +
          'Notes are proposed (not directly accepted) — they require user review before becoming permanent knowledge. ' +
          'Always include source references when applicable.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab to add the note to.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
            title: {
              type: 'string',
              description: 'A concise, descriptive title for the note.',
            },
            content: {
              type: 'string',
              description: 'The full content of the note (insights, analysis, hypothesis).',
            },
            sourceIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'UUIDs of sources that support this note.',
            },
            tags: {
              type: 'array',
              items: { type: 'string' },
              description: 'Tags for categorization.',
            },
            proposedBy: {
              type: 'string',
              description: 'Identifier of the agent proposing this note.',
            },
          },
          required: ['labId', 'title', 'content'],
        },
        execute: async (input: {
          labId: string;
          projectId: string;
          title: string;
          content: string;
          sourceIds?: string[];
          tags?: string[];
          proposedBy?: string;
        }) => {
          await this.accessPolicy.assertLabInProject(input.labId as UUID, input.projectId as UUID);
          const note = await this.createNoteUseCase.execute({
            labId: input.labId as UUID,
            title: input.title,
            content: input.content,
            sourceIds: (input.sourceIds ?? []) as UUID[],
            tags: input.tags ?? [],
            proposedBy: input.proposedBy ?? 'agent',
          });
          return WorkspaceToolResultHelper.build('knowledge_note', 'proposed', {
            id: note.id,
            name: note.title,
            extra: { status: note.status },
          });
        },
      },
      {
        name: 'generate_knowledge_artifact',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Generate a knowledge artifact (document, summary, FAQ, specification, report, or plan) from Knowledge Lab content. ' +
          'Artifacts are structured deliverables produced from the knowledge base. ' +
          'Include citations and source references for traceability.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
            artifactType: {
              type: 'string',
              enum: Object.values(KnowledgeArtifactType),
              description: 'Type of artifact to generate.',
            },
            title: { type: 'string', description: 'Title of the artifact.' },
            content: {
              type: 'string',
              description: 'The full content of the artifact (markdown supported).',
            },
            sourceIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Source IDs referenced in this artifact.',
            },
            citations: {
              type: 'array',
              items: { type: 'string' },
              description: 'Human-readable citation strings.',
            },
            createdBy: {
              type: 'string',
              description: 'Identifier of the agent creating this artifact.',
            },
          },
          required: ['labId', 'artifactType', 'title', 'content'],
        },
        execute: async (input: {
          labId: string;
          projectId: string;
          artifactType: KnowledgeArtifactType;
          title: string;
          content: string;
          sourceIds?: string[];
          citations?: string[];
          createdBy?: string;
        }) => {
          await this.accessPolicy.assertLabInProject(input.labId as UUID, input.projectId as UUID);
          const artifact = await this.createArtifactUseCase.execute({
            labId: input.labId as UUID,
            artifactType: input.artifactType,
            title: input.title,
            content: input.content,
            sourceIds: (input.sourceIds ?? []) as UUID[],
            citations: input.citations ?? [],
            createdBy: input.createdBy ?? 'agent',
          });
          return WorkspaceToolResultHelper.build('knowledge_artifact', 'generated', {
            id: artifact.id,
            name: artifact.title,
            extra: {
              artifactType: artifact.artifactType,
              status: artifact.status,
            },
          });
        },
      },
      {
        name: 'query_knowledge_notes',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List notes in a Knowledge Lab. Notes are proposed insights, hypotheses, or derived knowledge. ' +
          'Filter by status to see pending proposals or accepted knowledge.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
            status: {
              type: 'string',
              enum: ['proposed', 'accepted', 'rejected'],
              description: 'Filter notes by status.',
            },
          },
          required: ['labId'],
        },
        execute: async ({ labId, projectId, status }: { labId: string; projectId: string; status?: string }) => {
          await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
          const notes = await this.noteRepository.findByLabId(labId as UUID, {
            status,
          });
          return WorkspaceToolResultHelper.build('knowledge_notes', 'listed', {
            extra: {
              count: notes.length,
              notes: notes.map((n) => ({
                id: n.id,
                title: n.title,
                content: n.content.slice(0, 200),
                status: n.status,
                proposedBy: n.proposedBy,
                tags: n.tags,
              })),
            },
          });
        },
      },
      {
        name: 'query_knowledge_artifacts',
        group: WORKSPACE_TOOL_GROUP,
        description: 'List artifacts generated from a Knowledge Lab. Artifacts are deliverables like documents, summaries, reports.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
          },
          required: ['labId'],
        },
        execute: async ({ labId, projectId }: { labId: string; projectId: string }) => {
          await this.accessPolicy.assertLabInProject(labId as UUID, projectId as UUID);
          const artifacts = await this.artifactRepository.findByLabId(labId as UUID);
          return WorkspaceToolResultHelper.build('knowledge_artifacts', 'listed', {
            extra: {
              count: artifacts.length,
              artifacts: artifacts.map((a) => ({
                id: a.id,
                title: a.title,
                artifactType: a.artifactType,
                status: a.status,
                createdBy: a.createdBy,
                citations: a.citations,
              })),
            },
          });
        },
      },
      {
        name: 'add_knowledge_source',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Add a new source to a Knowledge Lab. Sources can be text, code, file paths, or URLs. ' +
          'After adding, the source will need to be processed to index its content for search.',
        parametersSchema: {
          type: 'object',
          properties: {
            labId: {
              type: 'string',
              description: 'The UUID of the Knowledge Lab.',
            },
            projectId: { type: 'string', description: 'Active project ID.' },
            sourceType: {
              type: 'string',
              enum: Object.values(KnowledgeSourceType),
              description: 'Type of source being added.',
            },
            name: {
              type: 'string',
              description: 'Display name for the source.',
            },
            uri: {
              type: 'string',
              description: 'File path or URL (for file/url source types).',
            },
            content: {
              type: 'string',
              description: 'Direct text content (for text/code source types).',
            },
            mimeType: {
              type: 'string',
              description: 'MIME type of the source content.',
            },
            metadata: {
              type: 'object',
              description: 'Connector configuration: connectorId, read toolName, arguments, and optional bounded pagination.',
            },
          },
          required: ['labId', 'sourceType', 'name'],
        },
        execute: async (input: {
          labId: string;
          projectId: string;
          sourceType: KnowledgeSourceType;
          name: string;
          uri?: string;
          content?: string;
          mimeType?: string;
          metadata?: Record<string, unknown>;
        }) => {
          await this.accessPolicy.assertLabInProject(input.labId as UUID, input.projectId as UUID);
          const source = await this.addSourceUseCase.execute({
            labId: input.labId as UUID,
            sourceType: input.sourceType,
            name: input.name,
            uri: input.uri ?? null,
            content: input.content ?? null,
            mimeType: input.mimeType ?? null,
            metadata: input.metadata ?? null,
          });
          return WorkspaceToolResultHelper.build('knowledge_source', 'added', {
            id: source.id,
            name: source.name,
            extra: { sourceType: source.sourceType, status: source.status },
          });
        },
      },
    ];
    registerTools(
      this.toolRegistry,
      definitions.map((definition) => ({
        ...definition,
        execute: async (input, abortSignal, scope) => {
          const activeProjectId = scope?.projectId ?? input.__activeProjectId;
          if (activeProjectId && input.projectId && input.projectId !== activeProjectId) {
            throw new Error('Knowledge operation denied: projectId does not match the active project');
          }
          // Explicit public projectId remains supported for administrative callers without chat context.
          const projectId = activeProjectId ?? input.projectId;
          if (!projectId) throw new Error('Knowledge operation requires an active project or explicit administrative projectId');
          return definition.execute?.({ ...input, projectId }, abortSignal, scope);
        },
      })),
    );
  }
}
