import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.type';

// Neither entry below provides an `execute` handler: both subagent-spawning
// tools are routed through SubagentExecutorService in the messages module,
// which intercepts them before the generic tool-discovery execute path runs.
export const SubagentTools: Record<string, ToolDefinition> = {
  spawn_subagent: {
    name: 'spawn_subagent',
    description:
      'Spawn a subagent to complete a specific task autonomously. The subagent runs as an independent LLM conversation and returns the result when done.',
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
            'Optional role/personality for the subagent. Defaults to a general helpful assistant.',
        },
      },
      required: ['prompt'],
    },
  },
  spawn_subagent_team: {
    name: 'spawn_subagent_team',
    description:
      'Spawn a team of subagents coordinated by a leader. The leader analyzes the objective, delegates tasks to worker subagents, and returns a synthesized result.',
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
          description:
            'Suggested subtasks for the team. The leader may adjust, split, or reorganize these.',
        },
        leaderSystemPrompt: {
          type: 'string',
          description: 'Optional additional instructions for the team leader',
        },
      },
      required: ['objective', 'suggestedTasks'],
    },
  },
};
