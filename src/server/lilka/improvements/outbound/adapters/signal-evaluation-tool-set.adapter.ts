import { Injectable } from '@nestjs/common';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { EvaluatorContextContract } from '../../domain/contracts/evaluator-context.contract';
import { SignalEvaluationToolSetContract, type SubmittedProposal } from '../../domain/contracts/signal-evaluation-tool-set.contract';
import { ImprovementRepository } from '../../domain/repositories/improvement.repository';
import { CreateImprovementProposalUseCase } from '../../domain/use-cases/create-improvement-proposal.use-case';

@Injectable()
export class SignalEvaluationToolSetAdapter implements SignalEvaluationToolSetContract {
  constructor(
    private readonly context: EvaluatorContextContract,
    private readonly repository: ImprovementRepository,
    private readonly createProposalUseCase: CreateImprovementProposalUseCase,
  ) {}

  build(scopeType: MemoryScopeType, scopeId: UUID | null, signalId?: string | null): { tools: ToolSet; proposals: SubmittedProposal[] } {
    const proposals: SubmittedProposal[] = [];

    const tools: ToolSet = {
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_conversation_history: tool({
        description: 'Read the message history of a conversation.',
        inputSchema: jsonSchema<{ conversationId: string }>({
          type: 'object',
          properties: { conversationId: { type: 'string' } },
          required: ['conversationId'],
        }),
        execute: async ({ conversationId }) => this.context.queryConversationHistory(conversationId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_agent_details: tool({
        description: 'Read agent details including system prompt.',
        inputSchema: jsonSchema<{ agentId: string }>({ type: 'object', properties: { agentId: { type: 'string' } }, required: ['agentId'] }),
        execute: async ({ agentId }) => this.context.queryAgentDetails(agentId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_skill_files: tool({
        description: 'Read all files of a skill.',
        inputSchema: jsonSchema<{ skillId: string }>({ type: 'object', properties: { skillId: { type: 'string' } }, required: ['skillId'] }),
        execute: async ({ skillId }) => this.context.querySkillFiles(skillId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_memories: tool({
        description: 'Read memories for a given scope.',
        inputSchema: jsonSchema<{ scopeType: string; scopeId: string | null }>({
          type: 'object',
          properties: { scopeType: { type: 'string' }, scopeId: { type: 'string', nullable: true } },
          required: ['scopeType'],
        }),
        execute: async ({ scopeType: st, scopeId: si }) => this.context.queryMemories(st, (si as UUID) ?? null),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      list_signals: tool({
        description: 'List recent improvement signals for a scope.',
        inputSchema: jsonSchema<{ scopeType?: string; scopeId?: string | null }>({
          type: 'object',
          properties: { scopeType: { type: 'string' }, scopeId: { type: 'string', nullable: true } },
        }),
        execute: async ({ scopeType: st, scopeId: si }) =>
          this.repository.querySignals({ scopeType: st as MemoryScopeType, scopeId: (si as UUID) ?? null, take: 30 }),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      submit_proposal: tool({
        description: 'Submit an improvement proposal. Call this for each improvement you want to propose.',
        inputSchema: jsonSchema<{
          targetType: string;
          targetId?: string | null;
          title: string;
          rationale: string;
          proposedChange: Record<string, unknown>;
        }>({
          type: 'object',
          properties: {
            targetType: { type: 'string', enum: Object.values(ImprovementTargetType) },
            targetId: { type: 'string', nullable: true },
            title: { type: 'string' },
            rationale: { type: 'string' },
            proposedChange: { type: 'object' },
          },
          required: ['targetType', 'title', 'rationale', 'proposedChange'],
        }),
        execute: async (input) => {
          const proposal = await this.createProposalUseCase.execute({
            scopeType,
            scopeId,
            targetType: input.targetType as ImprovementTargetType,
            targetId: (input.targetId as UUID) ?? null,
            title: input.title,
            rationale: input.rationale,
            proposedChange: input.proposedChange,
            signalId: signalId ?? null,
          });
          proposals.push({ id: proposal.id, title: proposal.title });
          return { success: true, proposalId: proposal.id };
        },
      }),
    };

    return { tools, proposals };
  }
}
