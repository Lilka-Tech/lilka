import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

export const SubagentTools: Record<string, ToolDefinition> = {
  spawn_subagent: {
    name: 'spawn_subagent',
    description:
      'Spawn a subagent to complete a specific task autonomously. The subagent runs as an independent LLM conversation and returns the result when done. You must provide both the prompt (what to do) and the systemPrompt (who the subagent is).',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'The task or instruction for the subagent to complete',
        },
        systemPrompt: {
          type: 'string',
          description:
            'The full system prompt defining the subagent role, personality, and behavior. Write it as if onboarding a new assistant for this specific task.',
        },
      },
      required: ['prompt', 'systemPrompt'],
    },
  },
  spawn_subagent_team: {
    name: 'spawn_subagent_team',
    description:
      'Spawn a team of subagents coordinated by a leader. The leader analyzes the objective, delegates tasks to worker subagents, and returns a synthesized result. You must provide the objective, suggested tasks, and the leaderSystemPrompt.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        objective: {
          type: 'string',
          description: 'The overall objective for the team to accomplish',
        },
        suggestedTasks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Suggested subtasks for the team. The leader may adjust, split, or reorganize these.',
        },
        leaderSystemPrompt: {
          type: 'string',
          description: 'The full system prompt for the team leader, including coordination strategy and how to delegate to worker subagents.',
        },
      },
      required: ['objective', 'suggestedTasks', 'leaderSystemPrompt'],
    },
  },
};
