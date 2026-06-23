import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { ImprovementRepository } from '@/server/lilka/improvements/domain/repositories/improvement.repository';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const IMPROVEMENT_WORKSPACE_TOOL_NAMES = ['list_unprocessed_signals', 'mark_signals_processed', 'submit_improvement_proposal'] as const;

@Injectable()
export class ImprovementTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly repository: ImprovementRepository,
    private readonly createProposalUseCase: CreateImprovementProposalUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_unprocessed_signals',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Lists improvement signals that have not yet been processed.',
        parametersSchema: {
          type: 'object',
          properties: {
            limit: { type: 'number', description: 'Max results (default 30, max 50).' },
          },
        },
        execute: async ({ limit }: { limit?: number }) => {
          const take = Math.min(limit ?? 30, 50);
          const signals = await this.repository.findUnprocessedSignals({});

          const result = signals.slice(0, take).map((s) => ({
            id: s.id,
            type: s.type,
            scopeType: s.scopeType,
            scopeId: s.scopeId,
            source: s.source,
            conversationId: s.conversationId,
            taskId: s.taskId,
            content: s.content?.slice(0, 500) ?? null,
            createdAt: s.createdAt,
          }));

          return WorkspaceToolResultHelper.build('improvement_signals', 'listed', { extra: { count: result.length, signals: result } });
        },
      },
      {
        name: 'mark_signals_processed',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Mark improvement signal IDs as processed.',
        parametersSchema: {
          type: 'object',
          properties: {
            signalIds: { type: 'array', items: { type: 'string' }, description: 'Array of signal UUIDs to mark as processed.' },
          },
          required: ['signalIds'],
        },
        execute: async ({ signalIds }: { signalIds: string[] }) => {
          await this.repository.markSignalsAsProcessed(signalIds as UUID[]);
          return WorkspaceToolResultHelper.build('improvement_signals', 'processed', { extra: { count: signalIds.length } });
        },
      },
      {
        name: 'submit_improvement_proposal',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Submit an improvement proposal for an agent prompt, agency, skill, or skill file. ' +
          'Validates input and creates a proposal that may be auto-applied or queued for review based on policy.',
        parametersSchema: {
          type: 'object',
          properties: {
            targetType: {
              type: 'string',
              enum: [ImprovementTargetType.AGENT_PROMPT, ImprovementTargetType.AGENCY, ImprovementTargetType.SKILL, ImprovementTargetType.SKILL_FILE],
              description: 'The type of entity being improved.',
            },
            targetId: { type: 'string', description: 'UUID of the target entity (optional).' },
            title: { type: 'string', description: 'Proposal title (min 12 chars).' },
            rationale: { type: 'string', description: 'Explanation of why this improvement is needed (min 80 chars).' },
            proposedChange: { type: 'object', description: 'Object describing the proposed change.' },
          },
          required: ['targetType', 'title', 'rationale', 'proposedChange'],
        },
        execute: async (input: {
          targetType: ImprovementTargetType;
          targetId?: string;
          title: string;
          rationale: string;
          proposedChange: Record<string, unknown>;
        }) => {
          if (input.title.length < 12) {
            return WorkspaceToolResultHelper.fail({ error: 'Title must be at least 12 characters.', code: 'VALIDATION_ERROR' });
          }
          if (input.rationale.length < 80) {
            return WorkspaceToolResultHelper.fail({ error: 'Rationale must be at least 80 characters.', code: 'VALIDATION_ERROR' });
          }

          const proposal = await this.createProposalUseCase.execute({
            scopeType: MemoryScopeType.USER,
            scopeId: null,
            targetType: input.targetType,
            targetId: (input.targetId as UUID) ?? null,
            title: input.title,
            rationale: input.rationale,
            proposedChange: input.proposedChange,
          });

          return WorkspaceToolResultHelper.build('improvement_proposal', 'created', { id: proposal.id, name: proposal.title });
        },
      },
    ]);
  }
}
