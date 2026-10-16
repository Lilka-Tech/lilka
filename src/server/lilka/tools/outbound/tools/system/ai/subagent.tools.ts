import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

export const SubagentTools: Record<string, ToolDefinition> = {
  spawn_subagent: {
    name: 'spawn_subagent',
    description:
      'Spawn one autonomous subagent for a bounded, well-described subtask. Available only inside subagent teams: the team leader uses this to delegate to workers. The subagent runs as an independent LLM conversation and returns its final result when it calls `submit_result`. Provide a concrete task prompt and a full systemPrompt that defines the temporary agent role, boundaries, tools expectations, and output format. Instruct the subagent that it MUST call the `submit_result` tool to finish.',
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
            'The full system prompt defining the subagent role, expertise, boundaries, tool behavior, and response format. Write it as if onboarding a new assistant for this specific task. You MUST instruct the assistant to use the `submit_result` tool to conclude its work.',
        },
      },
      required: ['prompt', 'systemPrompt'],
    },
  },
  spawn_subagent_team: {
    name: 'spawn_subagent_team',
    description:
      'Spawn a coordinated temporary team of subagents led by a planning leader. This is the only root-level way to involve other agents. Use for broad work that benefits from multiple independent perspectives or parallel subtasks. The leader may refine the suggested task split, delegate to workers via spawn_subagent, compare results, and return one synthesized answer by calling `submit_result`. Provide a clear objective, suggested tasks, and a leader system prompt that defines coordination and quality standards.',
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
            'The full system prompt for the team leader, including delegation strategy, worker expectations, validation criteria, and final synthesis format. You MUST instruct the leader to use `submit_result` when the team has achieved the objective.',
        },
      },
      required: ['objective', 'suggestedTasks', 'leaderSystemPrompt'],
    },
  },
  submit_result: {
    name: 'submit_result',
    description:
      'Explicitly conclude your subtask execution and return the final output to your parent agent or leader. Calling this tool immediately terminates your execution. Do NOT output the final answer as regular text, you MUST pass it through this tool.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        result: {
          type: 'string',
          description: 'The final synthesized result, answer, or artifact to return to the parent.',
        },
      },
      required: ['result'],
    },
  },
  message_subagent: {
    name: 'message_subagent',
    description:
      'Send a message to one of YOUR persisted subagents (a child conversation you own) and get its reply. A subagent is a separate, durable conversation created from this one; address it by its id. The subagent runs a turn with your message as the prompt and returns its final response as this tool result. Scope is enforced: you can only message subagents that are direct children of THIS conversation. Use this to delegate or follow up with a long-lived subagent, as opposed to `spawn_subagent`, which runs an ephemeral in-process worker.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        subagentId: {
          type: 'string',
          description: 'The id of the subagent (child conversation) to message. It MUST be a direct child of the current conversation.',
        },
        message: {
          type: 'string',
          description: 'The message/prompt to send to the subagent. Be specific about the task, context, and the expected form of the answer.',
        },
      },
      required: ['subagentId', 'message'],
    },
  },
  ask_parent: {
    name: 'ask_parent',
    description:
      'Ask your parent agent (the leader that spawned you) a question and pause until it answers. Use this when you need a decision, clarification, missing context, or approval that only the parent can provide before you can continue. The parent answers in a fresh turn using its own model and the accumulated context of everything it has delegated and answered so far, then your execution resumes with the answer as this tool result. This does NOT end your execution (unlike `submit_result`); it is a mid-task round-trip. Ask one focused question at a time; include in `context` any details the parent needs to answer well.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'The single, focused question or request for the parent agent. Be specific about what decision or information you need to proceed.',
        },
        context: {
          type: 'string',
          description:
            'Optional background the parent needs to answer accurately (what you have done so far, options considered, relevant snippets or errors).',
        },
      },
      required: ['question'],
    },
  },
};
