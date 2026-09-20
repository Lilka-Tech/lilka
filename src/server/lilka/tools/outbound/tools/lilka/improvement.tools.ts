import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const IMPROVEMENT_WORKSPACE_TOOL_NAMES = ['propose_improvement', 'read_compression_prompt', 'update_compression_prompt'] as const;

const TARGET_TYPES = Object.values(ImprovementTargetType);

@Injectable()
export class ImprovementTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly createImprovementProposalUseCase: CreateImprovementProposalUseCase,
    private readonly behaviors: SystemBehaviorService,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'read_compression_prompt',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: true,
        description: 'Read the context-compression system prompt and revision of the current execution project.',
        parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: async (_input, _signal, scope) => {
          if (!scope?.projectId || !scope.agentId) throw new Error('Permission denied: execution project and agent required');
          const value = await this.behaviors.resolve('context-compression', scope.projectId);
          return { prompt: value.prompts.systemPrompt ?? value.prompts.prompt, revision: value.promptRevision };
        },
      },
      {
        name: 'update_compression_prompt',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: false,
        description:
          'Update the compression prompt in the current project after authorized evidence-based improvement. Requires the revision returned by read_compression_prompt. Never call recursively from this update.',
        parametersSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string', minLength: 1, maxLength: 100000 },
            expectedRevision: { type: 'string' },
            reason: { type: 'string', minLength: 1, maxLength: 2000 },
          },
          required: ['prompt', 'expectedRevision', 'reason'],
          additionalProperties: false,
        },
        execute: async (input: { prompt: string; expectedRevision: string; reason: string }, _signal, scope) => {
          if (!scope?.projectId || !scope.agentId) throw new Error('Permission denied: execution project and agent required');
          const value = await this.behaviors.update({
            behaviorKey: 'context-compression',
            projectId: scope.projectId,
            prompts: { systemPrompt: input.prompt },
            expectedRevision: input.expectedRevision,
            reason: `agent:${scope.agentId}: ${input.reason}`,
          });
          return { revision: value.promptRevision, updated: true };
        },
      },
      {
        name: 'propose_improvement',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Submit a durable, evidence-based improvement proposal for review. ' +
          'Persists a structured proposal (agent prompt, skill, or agency flow) and notifies the user inbox. ' +
          'Use when you have concrete evidence and a ready-to-apply change — not for speculative advice.',
        parametersSchema: {
          type: 'object',
          properties: {
            targetType: {
              type: 'string',
              enum: TARGET_TYPES,
              description: 'What kind of Lilka instruction substrate this proposal improves.',
            },
            targetId: { type: 'string', description: 'UUID of the target agent, skill, or agency when known.' },
            targetName: { type: 'string', description: 'Human-readable target name for inbox display.' },
            title: { type: 'string', description: 'Technical, descriptive proposal title.' },
            rationale: { type: 'string', description: 'Evidence-backed explanation linking signals to the proposed change.' },
            proposedChange: {
              type: 'object',
              description: 'Structured payload ready to apply (e.g. skill files, agency steps, prompt delta).',
            },
            validationPlan: { type: 'string', description: 'How a reviewer can verify the improvement works.' },
            riskAssessment: { type: 'string', description: 'Risks, rigidity concerns, or conflicts with other rules.' },
            metadata: { type: 'object', description: 'Optional evidence handles (conversationId, messageId, taskId).' },
          },
          required: ['targetType', 'title', 'rationale', 'proposedChange'],
        },
        execute: async (
          input: {
            targetType: ImprovementTargetType;
            targetId?: string;
            targetName?: string;
            title: string;
            rationale: string;
            proposedChange: Record<string, unknown>;
            validationPlan?: string;
            riskAssessment?: string;
            metadata?: Record<string, unknown>;
          },
          _signal,
          scope,
        ) => {
          if (!scope?.projectId) throw new Error('An execution project is required for improvement proposals');
          const proposal = await this.createImprovementProposalUseCase.execute({
            projectId: scope.projectId,
            source: 'agent',
            targetType: input.targetType,
            targetId: input.targetId ?? null,
            targetName: input.targetName ?? null,
            title: input.title,
            rationale: input.rationale,
            proposedChange: input.proposedChange,
            validationPlan: input.validationPlan ?? null,
            riskAssessment: input.riskAssessment ?? null,
            metadata: input.metadata ?? null,
          });

          return WorkspaceToolResultHelper.build('improvement_proposal', 'created', {
            id: proposal.id,
            name: proposal.title,
            extra: {
              targetType: proposal.targetType,
              targetId: proposal.targetId,
              status: proposal.status,
            },
          });
        },
      },
    ]);
  }
}
