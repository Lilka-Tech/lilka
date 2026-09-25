import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { GuideService } from '../application/guide.service';
import { GuideReadEntity } from '../domain/entities/guide-read.entity';

/** Guide tools hard-require an active project; consult these to drop them from a project-less tool set. */
export const GUIDE_WORKSPACE_TOOL_NAMES = ['list_guides', 'search_guides', 'read_guide'] as const;

@Injectable()
export class GuideTools implements OnModuleInit {
  constructor(
    private readonly registry: ToolRegistryAdapter,
    private readonly guides: GuideService,
    @InjectRepository(GuideReadEntity) private readonly reads: Repository<GuideReadEntity>,
  ) {}
  onModuleInit() {
    this.registry.register('list_guides', {
      name: 'list_guides',
      group: WORKSPACE_TOOL_GROUP,
      description: 'List the Guides available in the active project. Guide contents are not returned.',
      parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: async ({ __activeProjectId, __activeAgentId }: { __activeProjectId?: string | null; __activeAgentId?: string | null }) => {
        if (!__activeProjectId) throw new Error('Guide discovery requires an active project');
        return (await this.guides.listAccessible(__activeProjectId, __activeAgentId))
          .filter((guide) => guide.isActive)
          .map(({ managedContent: _content, ...guide }) => guide);
      },
    });
    this.registry.register('search_guides', {
      name: 'search_guides',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Search Guide metadata in the active project without loading full content.',
      parametersSchema: {
        type: 'object',
        properties: { query: { type: 'string', minLength: 1, maxLength: 200 } },
        required: ['query'],
        additionalProperties: false,
      },
      execute: async ({ query, __activeProjectId, __activeAgentId }: { query: string; __activeProjectId?: string | null; __activeAgentId?: string | null }) => {
        if (!__activeProjectId) throw new Error('Guide search requires an active project');
        const term = query.toLocaleLowerCase();
        return (await this.guides.listAccessible(__activeProjectId, __activeAgentId))
          .filter((guide) => guide.isActive && `${guide.name} ${guide.description} ${guide.kind}`.toLocaleLowerCase().includes(term))
          .map(({ managedContent: _content, ...guide }) => guide);
      },
    });
    this.registry.register('read_guide', {
      name: 'read_guide',
      group: WORKSPACE_TOOL_GROUP,
      description: 'Read one Guide from the active project by id.',
      parametersSchema: { type: 'object', properties: { guideId: { type: 'string', format: 'uuid' } }, required: ['guideId'], additionalProperties: false },
      execute: async ({
        guideId,
        __activeProjectId,
        __activeAgentId,
        __generationRunId,
      }: {
        guideId: string;
        __activeProjectId?: string | null;
        __activeAgentId?: string | null;
        __generationRunId?: string | null;
      }) => {
        if (!__activeProjectId) throw new Error('Guide reading requires an active project');
        const guide = (await this.guides.listAccessible(__activeProjectId, __activeAgentId)).find(
          (candidate) => candidate.id === guideId && candidate.isActive,
        );
        if (!guide) throw new Error('Guide not found in active project');
        const content = await this.guides.content(guide);
        await this.reads.save(
          this.reads.create({
            projectId: __activeProjectId,
            guideId: guide.id,
            agentId: __activeAgentId ?? null,
            generationRunId: __generationRunId ?? null,
            version: guide.version,
            contentHash: guide.contentHash,
            estimatedTokens: Math.ceil(content.length / 4),
          }),
        );
        return { id: guide.id, name: guide.name, kind: guide.kind, version: guide.version, hash: guide.contentHash, content };
      },
    });
  }
}
