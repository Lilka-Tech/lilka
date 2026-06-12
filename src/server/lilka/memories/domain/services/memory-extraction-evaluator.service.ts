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

    const activeScopes = await this.resolveActiveScopes(conversation);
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
      '## Required behavior',
      'You are the Lilka Memory Agent, an expert at capturing and replicating durable technical and behavioral knowledge.',
      '',
      '### Core Directives',
      '- **Tone and Style**: ALWAYS write memories in the **third person**, using an objective, declarative, and impersonal tone. (e.g., "The user implemented feature X using library Y", instead of "I think we should use Y").',
      '- **Factual and Detailed**: Capture specific technical decisions, architectural patterns, exact file paths, shell commands, recurring errors, and precise user preferences. Avoid vague generalizations.',
      '- **Contextual Explanation**: Each granular memory must explain "what was done", "how it was done", and "why it was decided".',
      '- **Multi-Level Replication**: When a lesson is learned, it MUST be replicated across ALL active scopes using `create_contextual_memories`. Tailor the content slightly: User (global preferences), Project (local conventions), Agency (workflow/quality), Agent (personality/habits).',
      '- **No Conversational Noise**: Exclude any chat-specific fluff, greetings, questions, doubts, or transient chatter. If the user asks a question that leads to a decision, record only the decision and its rationale.',
      '- **Append-Only Mindset**: Granular memories (MemPalace) are append-only logs. Do not delete them unless they are factually incorrect. Consolidation happens later.',
      '- **Inspect Before Writing**: Use `query_memories` and `query_memory_profiles` to avoid redundant duplicates.',
      '',
      '### Constraints',
      '- Never store secrets, tokens, passwords, private keys, or payment data.',
      '- Do not modify the agent systemPrompt field directly.',
      '- Principal profiles are consolidated after granular writes; do not update a principal profile during extraction unless explicitly requested.',
      '',
      '## Conversation history',
      formattedHistory,
    ].join('\n');
  }

  private async resolveActiveScopes(conversation: MemoryExtractionConversation): Promise<MemoryExtractionScope[]> {
    const scopes: MemoryExtractionScope[] = [
      {
        scopeType: MemoryScopeType.USER,
        scopeId: null,
        label: 'Usuário / global',
        reason: 'Cross-project user preferences, communication style, daily-use expectations, and durable operating habits.',
      },
    ];

    if (conversation.projectId) {
      scopes.push({
        scopeType: MemoryScopeType.PROJECT,
        scopeId: conversation.projectId,
        label: `Projeto ${conversation.projectId}`,
        reason: 'Project-specific conventions, decisions, paths, commands, technical context, and recurring project workflow.',
      });
    }

    const agencyId = this.resolveAgencyId(conversation);
    if (agencyId) {
      scopes.push({
        scopeType: MemoryScopeType.AGENCY,
        scopeId: agencyId,
        label: conversation.targetName ? `Agência ${conversation.targetName}` : `Agência ${agencyId}`,
        reason: 'Agency workflow rules, execution behavior, step conventions, quality gates, and agency-specific corrections.',
      });

      const agentIds = await this.context.queryAgencyAgents(agencyId);
      for (const agentId of agentIds) {
        scopes.push({
          scopeType: MemoryScopeType.AGENT,
          scopeId: agentId,
          label: `Agente (via Agência) ${agentId}`,
          reason: 'Agent-specific response style, validation habits, tool-use corrections, failures, and behavior that should follow this agent.',
        });
      }
    }

    const agentId = this.resolveAgentId(conversation);
    if (agentId) {
      if (!scopes.find((s) => s.scopeType === MemoryScopeType.AGENT && s.scopeId === agentId)) {
        scopes.push({
          scopeType: MemoryScopeType.AGENT,
          scopeId: agentId,
          label: conversation.targetName ? `Agente ${conversation.targetName}` : `Agente ${agentId}`,
          reason: 'Agent-specific response style, validation habits, tool-use corrections, failures, and behavior that should follow this agent.',
        });
      }
    }

    return scopes;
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
