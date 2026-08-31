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
    const history = await this.context.queryConversationHistory(conversationId);
    if (history.length === 0) return { processed: true, changes: [] };

    const scopes: MemoryExtractionScope[] = [];
    const userIds = [...new Set(history.map((message) => message.actorUserId).filter((id): id is UUID => Boolean(id)))];
    for (const userId of userIds) {
      scopes.push({
        scopeType: MemoryScopeType.USER,
        scopeId: userId,
        label: `Usuário privado ${userId}`,
        reason: 'Personal preferences, working style, and durable cross-project learnings owned exclusively by this account.',
      });
    }
    if (conversation.projectId) {
      scopes.push({
        scopeType: MemoryScopeType.PROJECT,
        scopeId: conversation.projectId,
        label: `Projeto compartilhado ${conversation.projectId}`,
        reason: 'Shareable architecture, business rules, decisions, technical handles, conventions, boundaries, and pitfalls.',
      });
    }
    if (!scopes.length) return { processed: true, changes: [], skippedReason: 'memory-scope-missing' };

    const allChanges: MemoryExtractionChange[] = [];
    const failures: string[] = [];
    for (const scope of scopes) {
      const scopedHistory = scope.scopeType === MemoryScopeType.USER ? history.filter((message) => message.actorUserId === scope.scopeId) : history;
      if (!scopedHistory.length) continue;
      const { tools, changes } = await this.toolSet.build({
        conversationId,
        agentId: this.resolveAgentId(conversation),
        agencyId: this.resolveAgencyId(conversation),
        projectId: conversation.projectId ?? null,
        scopes: [scope],
      });
      try {
        await this.managementAi.run({
          config: resolvedConfig,
          userPrompt: this.formatExtractionPrompt(conversation, scopedHistory, scope),
          tools,
          maxSteps: 30,
        });
        allChanges.push(...changes);
      } catch (error) {
        allChanges.push(...changes);
        failures.push(`${scope.scopeType}/${scope.scopeId}: ${this.errorMessage(error)}`);
        this.logger.error(
          `Memory extraction pass failed for conversation ${conversationId} (${scope.scopeType}/${scope.scopeId}): ${this.errorMessage(error)}`,
        );
      }
    }
    this.logger.info(`Memory extraction completed for conversation ${conversationId}: changes=${allChanges.length}, failedPasses=${failures.length}`);
    if (failures.length === scopes.length && allChanges.length === 0) throw new Error(failures.join('; '));
    return { processed: true, changes: allChanges, skippedReason: failures.length ? `partial-failure: ${failures.join('; ')}` : undefined };
  }

  private formatExtractionPrompt(conversation: MemoryExtractionConversation, history: MemoryExtractionMessage[], scope: MemoryExtractionScope): string {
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
      `- Exact isolated scope: ${scope.scopeType}/${scope.scopeId}`,
      `- Created: ${conversation.createdAt.toISOString()}`,
      `- Last updated: ${conversation.updatedAt.toISOString()}`,
      '',
      '## Active memory scope for this extraction',
      `- ${scope.scopeType}/${scope.scopeId}: ${scope.reason}`,
      '',
      '## Execution contract',
      `- Follow the canonical ${scope.scopeType}-memory curation policy from your system prompt.`,
      `- Read and write only ${scope.scopeType} scope ${scope.scopeType}/${scope.scopeId}.`,
      '- Query the current memories and principal profile for this exact scope before writing.',
      '- Update the complete principal profile only when durable knowledge for this exact scope changed.',
      '- If nothing durable changed, call `finish_memory_extraction` without mutating memory.',
      `- Never create, read, or update ${scope.scopeType === MemoryScopeType.USER ? 'project' : 'user'} memory in this pass.`,
      '',
      '## Conversation history',
      formattedHistory,
    ].join('\n');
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
