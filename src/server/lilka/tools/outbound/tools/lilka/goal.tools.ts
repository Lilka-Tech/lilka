import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { QueryGoalUseCase } from '@/server/lilka/goals/domain/use-cases/query-goal.use-case';
import { UpdateGoalStatusUseCase } from '@/server/lilka/goals/domain/use-cases/update-goal-status.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const GOAL_WORKSPACE_TOOL_NAMES = ['get_goal', 'update_goal'] as const;

type AgentGoalUpdateStatus = 'complete' | 'blocked' | 'paused';

@Injectable()
export class GoalTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryGoal: QueryGoalUseCase,
    private readonly updateGoalStatus: UpdateGoalStatusUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'get_goal',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Read the persistent goal attached to the current conversation, including status, objective, completed state, turn count, and the last turn outcome.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async (input: { __activeConversationId?: string | null }) => {
          const conversationId = this.activeConversation(input);
          if (!conversationId) return this.missingConversation();
          const goal = await this.queryGoal.execute(conversationId);
          return {
            goal: goal
              ? {
                  id: goal.id,
                  conversationId: goal.conversationId,
                  objective: goal.objective,
                  status: goal.status,
                  completed: goal.completed,
                  turns: goal.turns,
                  pauseReason: goal.pauseReason,
                  lastTurn: goal.lastTurn,
                }
              : null,
          };
        },
      },
      {
        name: 'update_goal',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Update the existing goal for the current conversation. ' +
          'Set status "complete" only after a completion audit proves every requirement against concrete evidence. ' +
          'Set status "blocked" only when the same blocking condition has repeated for at least three consecutive goal turns and no meaningful progress is possible. ' +
          'Set status "paused" only at the user\'s explicit request. Never pause on your own initiative. ' +
          'Do not mark the goal complete because you are stopping work or because the conversation is ending.',
        parametersSchema: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['complete', 'blocked', 'paused'],
              description: 'New goal status. Only complete, blocked, or an explicitly requested pause are allowed.',
            },
            evidence: {
              type: 'string',
              description: 'Evidence from the completion or blocked audit: files, commands, test output, runtime behavior, or artifacts.',
            },
          },
          required: ['status'],
        },
        execute: async (input: { status: AgentGoalUpdateStatus; evidence?: string; __activeConversationId?: string | null }) => {
          const conversationId = this.activeConversation(input);
          if (!conversationId) return this.missingConversation();
          const status = input.status === 'complete' ? 'completed' : input.status;
          const goal = await this.updateGoalStatus.execute({
            conversationId,
            status,
            evidence: input.evidence ?? null,
            reason: input.status === 'paused' ? 'paused-at-user-request' : null,
          });
          if (!goal) {
            return WorkspaceToolResultHelper.fail({
              error: 'No goal is attached to this conversation.',
              code: 'GOAL_NOT_FOUND',
              cause: 'The conversation has no goal.md file.',
              nextStep: 'Start a goal with /goal before using update_goal.',
            });
          }
          return WorkspaceToolResultHelper.build('goal', status, {
            id: goal.id,
            extra: {
              status: goal.status,
              completed: goal.completed,
              turns: goal.turns,
              pauseReason: goal.pauseReason,
            },
          });
        },
      },
    ]);
  }

  private activeConversation(input: { __activeConversationId?: string | null }): string | null {
    return input.__activeConversationId?.trim() || null;
  }

  private missingConversation() {
    return WorkspaceToolResultHelper.fail({
      error: 'Goal tools require an active conversation.',
      code: 'GOAL_NO_ACTIVE_CONVERSATION',
      cause: 'The tool was invoked outside a conversation run.',
      nextStep: 'Use the goal tools from an agent chat conversation.',
    });
  }
}
