import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import {
  MemoryExtractionContextContract,
  type MemoryExtractionConversation,
  type MemoryExtractionMessage,
} from '../contracts/memory-extraction-context.contract';
import type { MemoryExtractionChange, MemoryExtractionScope } from '../contracts/memory-extraction-tool-set.contract';
import { MemoryExtractionToolSetContract } from '../contracts/memory-extraction-tool-set.contract';
import { MemoryManagementAiContract, type MemoryManagementConfig, MemoryManagementConfigContract } from '../contracts/memory-management-ai.contract';

export type MemoryExtractionResult = {
  processed: boolean;
  changes: MemoryExtractionChange[];
  skippedReason?: string;
};

@Injectable()
export class MemoryExtractionEvaluatorService {
  constructor(
    @InjectPinoLogger(MemoryExtractionEvaluatorService.name)
    private readonly logger: PinoLogger,
    private readonly managementConfig: MemoryManagementConfigContract,
    private readonly managementAi: MemoryManagementAiContract,
    private readonly context: MemoryExtractionContextContract,
    private readonly toolSet: MemoryExtractionToolSetContract,
  ) {}

  queryConfig(): Promise<MemoryManagementConfig | null> {
    return this.managementConfig.query();
  }

  async evaluateConversation(conversationId: UUID, config?: MemoryManagementConfig): Promise<MemoryExtractionResult> {
    const resolvedConfig = config ?? (await this.queryConfig());
    if (!resolvedConfig) {
      this.logger.warn('Memory extraction has no Memory Manager model configured');
      return { processed: false, changes: [], skippedReason: 'memory-manager-model-missing' };
    }

    const conversation = await this.context.queryConversation(conversationId);
    if (!conversation) return { processed: false, changes: [], skippedReason: 'conversation-not-found' };
    if (!conversation.projectId) return { processed: true, changes: [], skippedReason: 'project-scope-missing' };

    const history = await this.context.queryConversationHistory(conversationId);
    if (history.length === 0) return { processed: true, changes: [] };

    const activeScopes = this.resolveActiveScopes(conversation);
    const agentId = this.resolveAgentId(conversation);
    const agencyId = this.resolveAgencyId(conversation);
    const { tools, changes } = this.toolSet.build({
      conversationId,
      agentId,
      agencyId,
      projectId: conversation.projectId ?? null,
      scopes: activeScopes,
    });

    try {
      await this.managementAi.run({
        config: resolvedConfig,
        userPrompt: this.formatExtractionPrompt(conversation, history, activeScopes),
        tools,
        maxSteps: 30,
      });

      this.logger.info(`Memory extraction completed for conversation ${conversationId}: changes=${changes.length}`);
      return { processed: true, changes };
    } catch (error) {
      this.logger.error(`Memory extraction failed for conversation ${conversationId}: ${this.errorMessage(error)}`);
      if (changes.length > 0) {
        this.logger.warn(`Memory extraction failed after ${changes.length} changes; treating conversation as processed to avoid duplicate writes`);
        return { processed: true, changes };
      }
      throw error;
    }
  }

  private formatExtractionPrompt(
    conversation: MemoryExtractionConversation,
    history: MemoryExtractionMessage[],
    activeScopes: MemoryExtractionScope[],
  ): string {
    const agentId = this.resolveAgentId(conversation);
    const agencyId = this.resolveAgencyId(conversation);
    const agentScope = agentId ? `${MemoryScopeType.AGENT}/${agentId}` : 'none';
    const agencyScope = agencyId ? `${MemoryScopeType.AGENCY}/${agencyId}` : 'none';
    const projectScope = conversation.projectId ? `${MemoryScopeType.PROJECT}/${conversation.projectId}` : 'none';
    const formattedScopes = activeScopes.map((scope) => `- ${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}: ${scope.reason}`).join('\n');
    const formattedHistory = history
      .map((message, index) =>
        [`## Message ${index + 1}`, `- Role: ${message.role}`, `- Created: ${message.createdAt.toISOString()}`, message.content].join('\n'),
      )
      .join('\n\n');

    return [
      `Extract durable Lilka memories from conversation ${conversation.id}.`,
      '',
      '## Conversation',
      `- Title: ${conversation.title}`,
      `- Kind: ${conversation.kind}`,
      `- Surface: ${conversation.surface}`,
      `- User/global scope: ${MemoryScopeType.USER}`,
      `- Agent scope: ${agentScope}`,
      `- Agency scope: ${agencyScope}`,
      `- Project scope: ${projectScope}`,
      `- Created: ${conversation.createdAt.toISOString()}`,
      `- Last updated: ${conversation.updatedAt.toISOString()}`,
      '',
      '## Active memory scopes for this extraction',
      formattedScopes,
      '',
      '## Execution contract',
      '- Follow the canonical project-memory curation policy from your system prompt.',
      `- Read and write only project scope ${MemoryScopeType.PROJECT}/${conversation.projectId}.`,
      '- Query the current project memories and principal profile before writing.',
      '- Update the complete principal project profile in this run only when durable project knowledge changed.',
      '- If nothing durable changed, call `finish_memory_extraction` without mutating memory.',
      '- Never create or update user, agent, or agency memory in this workflow.',
      '',
      '## Conversation history',
      formattedHistory,
    ].join('\n');
  }

  private resolveActiveScopes(conversation: MemoryExtractionConversation): MemoryExtractionScope[] {
    if (!conversation.projectId) return [];
    return [
      {
        scopeType: MemoryScopeType.PROJECT,
        scopeId: conversation.projectId,
        label: `Projeto ${conversation.projectId}`,
        reason: 'Project-specific architecture, decisions, paths, commands, constraints, validation rules, and recurring pitfalls.',
      },
    ];
  }

  private resolveAgentId(conversation: MemoryExtractionConversation): UUID | null {
    return conversation.kind === ConversationKind.AGENT ? (conversation.targetId ?? null) : null;
  }

  private resolveAgencyId(conversation: MemoryExtractionConversation): UUID | null {
    return conversation.kind === ConversationKind.AGENCY ? (conversation.targetId ?? null) : null;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
