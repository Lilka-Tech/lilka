import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

export const SubagentTools: Record<string, ToolDefinition> = {
  spawn_subagent: {
    name: 'spawn_subagent',
    description:
      'Spawn one autonomous subagent for a bounded, well-described subtask. The subagent runs as an independent LLM conversation and returns its final result. Use this for parallel research, focused code review, alternate analysis, or specialist work that can be judged from a written result. Provide a concrete task prompt and a full systemPrompt that defines the temporary agent role, boundaries, tools expectations, and output format.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'The specific task, context, expected output, and stopping condition for the subagent.',
        },
        systemPrompt: {
          type: 'string',
          description:
            'The full system prompt defining the subagent role, expertise, boundaries, tool behavior, and response format. Write it as if onboarding a new assistant for this specific task.',
        },
      },
      required: ['prompt', 'systemPrompt'],
    },
  },
  spawn_subagent_team: {
    name: 'spawn_subagent_team',
    description:
      'Spawn a coordinated temporary team of subagents led by a planning leader. Use for broad work that benefits from multiple independent perspectives or parallel subtasks. The leader may refine the suggested task split, delegate to workers, compare results, and return one synthesized answer. Provide a clear objective, suggested tasks, and a leader system prompt that defines coordination and quality standards.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        objective: {
          type: 'string',
          description: 'The overall outcome the team must accomplish and how success should be judged.',
        },
        suggestedTasks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Suggested subtasks or investigation tracks. The leader may adjust, split, merge, or reorder them.',
        },
        leaderSystemPrompt: {
          type: 'string',
          description:
            'The full system prompt for the team leader, including delegation strategy, worker expectations, validation criteria, and final synthesis format.',
        },
      },
      required: ['objective', 'suggestedTasks', 'leaderSystemPrompt'],
    },
  },
};
