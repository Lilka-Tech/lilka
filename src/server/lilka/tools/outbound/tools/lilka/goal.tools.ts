import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { MAX_GOAL_ITERATIONS, MIN_GOAL_ITERATIONS } from '@/server/lilka/goals/domain/types/goal.types';
import { ChangeGoalStatusUseCase } from '@/server/lilka/goals/domain/use-cases/change-goal-status.use-case';
import { CreateGoalUseCase } from '@/server/lilka/goals/domain/use-cases/create-goal.use-case';
import { QueryGoalByIdUseCase } from '@/server/lilka/goals/domain/use-cases/query-goal-by-id.use-case';
import { QueryGoalsUseCase } from '@/server/lilka/goals/domain/use-cases/query-goals.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const GOAL_WORKSPACE_TOOL_NAMES = ['list_goals', 'create_goal', 'start_goal', 'pause_goal', 'complete_goal', 'cancel_goal'] as const;

@Injectable()
export class GoalTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryGoalsUseCase: QueryGoalsUseCase,
    private readonly queryGoalByIdUseCase: QueryGoalByIdUseCase,
    private readonly createGoalUseCase: CreateGoalUseCase,
    private readonly changeGoalStatusUseCase: ChangeGoalStatusUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_goals',
        group: WORKSPACE_TOOL_GROUP,
        description: 'List persistent Lilka goals, including loop progress, executor, current task, hard loop limit, and latest summary.',
        parametersSchema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['active', 'paused', 'completed', 'failed', 'blocked', 'cancelled'], description: 'Optional goal status filter.' },
          },
        },
        execute: async ({ status }: { status?: 'active' | 'paused' | 'completed' | 'failed' | 'blocked' | 'cancelled' }) => {
          const goals = await this.queryGoalsUseCase.execute(status ? { status } : undefined);
          return goals.map((goal) => ({
            id: goal.id,
            title: goal.title,
            status: goal.status,
            executorType: goal.executorType,
            agentId: goal.agentId,
            agencyId: goal.agencyId,
            currentTaskId: goal.currentTaskId,
            iterationCount: goal.iterationCount,
            maxIterations: goal.maxIterations,
            summary: goal.summary,
            lastDecisionReason: goal.lastDecisionReason,
          }));
        },
      },
      {
        name: 'create_goal',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a bounded persistent goal loop. maxIterations is mandatory and prevents infinite loops. ' +
          'The goal repeatedly creates agent or agency tasks until output reports goal_status: complete, blocked, or the loop limit is reached.',
        parametersSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short goal title.' },
            objective: { type: 'string', description: 'Concrete objective the agent or agency must accomplish.' },
            successCriteria: { type: 'string', description: 'Explicit criteria for marking goal_status: complete.' },
            stopConditions: { type: 'string', description: 'Conditions where the loop should stop as blocked.' },
            maxIterations: {
              type: 'number',
              minimum: MIN_GOAL_ITERATIONS,
              maximum: MAX_GOAL_ITERATIONS,
              description: `Required hard loop limit from ${MIN_GOAL_ITERATIONS} to ${MAX_GOAL_ITERATIONS}.`,
            },
            executorType: { type: 'string', enum: ['agent', 'agency'], description: 'Whether the goal should run one agent or one agency workflow.' },
            agentId: { type: 'string', description: 'Required when executorType is agent.' },
            agencyId: { type: 'string', description: 'Required when executorType is agency.' },
            autoStart: { type: 'boolean', description: 'If false, create paused. Default: true.' },
          },
          required: ['title', 'objective', 'maxIterations', 'executorType'],
        },
        execute: async (input: {
          title: string;
          objective: string;
          successCriteria?: string;
          stopConditions?: string;
          maxIterations: number;
          executorType: 'agent' | 'agency';
          agentId?: string;
          agencyId?: string;
          autoStart?: boolean;
        }) => {
          const goal = await this.createGoalUseCase.execute({
            ...input,
            agentId: input.agentId ?? null,
            agencyId: input.agencyId ?? null,
          });
          return WorkspaceToolResultHelper.build('goal', 'created', {
            id: goal.id,
            name: goal.title,
            extra: {
              status: goal.status,
              currentTaskId: goal.currentTaskId,
              iterationCount: goal.iterationCount,
              maxIterations: goal.maxIterations,
            },
          });
        },
      },
      this.statusTool('start_goal', 'Start or resume a paused goal and create the next bounded loop iteration when needed.', 'active'),
      this.statusTool('pause_goal', 'Pause an active goal. The current task is not cancelled; future iterations stop until resumed.', 'paused'),
      this.statusTool('complete_goal', 'Manually mark a goal completed and stop future loop iterations.', 'completed'),
      this.statusTool('cancel_goal', 'Cancel a goal and stop future loop iterations.', 'cancelled'),
    ]);
  }

  private statusTool(name: string, description: string, status: 'active' | 'paused' | 'completed' | 'cancelled') {
    return {
      name,
      group: WORKSPACE_TOOL_GROUP,
      description,
      parametersSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: 'Goal UUID.' } },
        required: ['id'],
      },
      execute: async ({ id }: { id: string }) => {
        const before = await this.queryGoalByIdUseCase.execute(id);
        const goal = await this.changeGoalStatusUseCase.execute(id, status);
        return WorkspaceToolResultHelper.build('goal', status, {
          id,
          name: goal?.title ?? before?.title,
          extra: {
            status: goal?.status,
            currentTaskId: goal?.currentTaskId,
            iterationCount: goal?.iterationCount,
            maxIterations: goal?.maxIterations,
          },
        });
      },
    };
  }
}
