/**
 * DotAgents script definitions for the subagent verbs. Each tool is a bridge
 * into the `subagents` capability, so the runtime keeps the turn control
 * (spawn, submit, ask) while the tool contract lives in `.agents/tools/ai/`.
 */
export type SubagentToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
  readOnly?: boolean;
};

const inspectDeliverySource = `type Context = {
  lilka: { subagents: { inspectDelivery(input: { subagentId: string; receiptId: string }): Promise<unknown> } };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  return context.lilka.subagents.inspectDelivery({
    subagentId: String(input.subagentId ?? ''),
    receiptId: String(input.receiptId ?? ''),
  });
}
`;

const messageSubagentSource = `type Context = {
  lilka: {
    subagents: {
      message(input: { subagentId: string; message: string; operationId?: string; retryFailed?: boolean }): Promise<unknown>;
    };
  };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  return context.lilka.subagents.message({
    subagentId: String(input.subagentId ?? ''),
    message: String(input.message ?? ''),
    ...(typeof input.operationId === 'string' ? { operationId: input.operationId } : {}),
    ...(input.retryFailed === true ? { retryFailed: true } : {}),
  });
}
`;

const askParentSource = `type Context = {
  lilka: { subagents: { askParent(input: { question: string; context?: string }): Promise<unknown> } };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  return context.lilka.subagents.askParent({
    question: String(input.question ?? ''),
    ...(input.context !== undefined ? { context: String(input.context) } : {}),
  });
}
`;

const submitResultSource = `type Context = {
  lilka: { subagents: { submitResult(input: { result: string }): Promise<unknown> } };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  return context.lilka.subagents.submitResult({ result: String(input.result ?? '') });
}
`;

const spawnSubagentSource = `type Context = {
  lilka: {
    subagents: {
      spawn(input: { prompt: string; systemPrompt: string; name?: string }): Promise<unknown>;
    };
  };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  return context.lilka.subagents.spawn({
    prompt: String(input.prompt ?? ''),
    systemPrompt: String(input.systemPrompt ?? ''),
    ...(typeof input.name === 'string' ? { name: input.name } : {}),
  });
}
`;

const spawnTeamSource = `type Context = {
  lilka: {
    subagents: {
      spawnTeam(input: {
        objective: string;
        suggestedTasks: string[];
        leaderSystemPrompt: string;
        leaderName?: string;
      }): Promise<unknown>;
    };
  };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  return context.lilka.subagents.spawnTeam({
    objective: String(input.objective ?? ''),
    suggestedTasks: Array.isArray(input.suggestedTasks) ? input.suggestedTasks.map(String) : [],
    leaderSystemPrompt: String(input.leaderSystemPrompt ?? ''),
    ...(typeof input.leaderName === 'string' ? { leaderName: input.leaderName } : {}),
  });
}
`;

export const SUBAGENT_TOOL_SPECS: readonly SubagentToolSpec[] = [
  {
    slug: 'spawn_subagent',
    description:
      'Spawn one autonomous subagent for a bounded, well-described subtask. Available only inside subagent teams: the team leader uses this to delegate to workers. The subagent runs as an independent LLM conversation and returns its final result when it calls `submit_result`. Provide a concrete task prompt and a full systemPrompt that defines the temporary agent role, boundaries, tools expectations, and output format. Instruct the subagent that it MUST call the `submit_result` tool to finish.',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 120,
          description: 'Descriptive name shown in the persisted child chat, sidebar and message links.',
        },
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
    source: spawnSubagentSource,
  },
  {
    slug: 'spawn_subagent_team',
    description:
      'Spawn a coordinated temporary team of subagents led by a planning leader. This is the only root-level way to involve other agents. Use for broad work that benefits from multiple independent perspectives or parallel subtasks. The leader may refine the suggested task split, delegate to workers via spawn_subagent, compare results, and return one synthesized answer by calling `submit_result`. Provide a clear objective, suggested tasks, and a leader system prompt that defines coordination and quality standards.',
    parameters: {
      type: 'object',
      properties: {
        leaderName: {
          type: 'string',
          minLength: 1,
          maxLength: 120,
          description: 'Descriptive name for the coordinating leader chat. Give each spawned worker its own descriptive name.',
        },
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
    source: spawnTeamSource,
  },
  {
    slug: 'submit_result',
    description:
      'Explicitly conclude your subtask execution and return the final output to your parent agent or leader. Calling this tool immediately terminates your execution. Do NOT output the final answer as regular text, you MUST pass it through this tool.',
    parameters: {
      type: 'object',
      properties: {
        result: {
          type: 'string',
          description: 'The final synthesized result, answer, or artifact to return to the parent.',
        },
      },
      required: ['result'],
    },
    source: submitResultSource,
  },
  {
    slug: 'message_subagent',
    description:
      'Send a message to a persisted direct child chat. A received delivery receipt proves the message was stored, independently of inference. executionStatus distinguishes processing, completed, failed or cancelled. If still processing, inspect the receipt; never resend because a reply is delayed. Repeated identical sends in one turn reuse their operation. Specify a new operationId for an intentional identical send; reuse a failed operationId with retryFailed=true to retry inference only when prior effects are safely ruled out. Names and conversation links are preserved.',
    parameters: {
      type: 'object',
      properties: {
        subagentId: {
          type: 'string',
          description: 'The id of the subagent (child conversation) to message. It MUST be a direct child of the current conversation.',
        },
        operationId: {
          type: 'string',
          minLength: 1,
          maxLength: 512,
          description: 'Stable identity for one logical delivery; reuse during recovery and choose a new ID for a new intentional send.',
        },
        retryFailed: {
          type: 'boolean',
          description: 'Explicitly retry a failed/cancelled inference using the existing USER and receipt, only when safe.',
        },
        message: {
          type: 'string',
          description: 'The message/prompt to send to the subagent. Be specific about the task, context, and the expected form of the answer.',
        },
      },
      required: ['subagentId', 'message'],
    },
    source: messageSubagentSource,
  },
  {
    slug: 'inspect_subagent_delivery',
    description:
      'Read the durable delivery receipt of a direct child chat. Confirms receipt separately from completion or failure of inference. Never sends a message or retries execution.',
    parameters: {
      type: 'object',
      properties: { subagentId: { type: 'string' }, receiptId: { type: 'string' } },
      required: ['subagentId', 'receiptId'],
      additionalProperties: false,
    },
    source: inspectDeliverySource,
    readOnly: true,
  },
  {
    slug: 'ask_parent',
    description:
      'Ask your parent agent (the leader that spawned you) a question and pause until it answers. Use this when you need a decision, clarification, missing context, or approval that only the parent can provide before you can continue. The parent answers in a fresh turn using its own model and the accumulated context of everything it has delegated and answered so far, then your execution resumes with the answer as this tool result. This does NOT end your execution (unlike `submit_result`); it is a mid-task round-trip. Ask one focused question at a time; include in `context` any details the parent needs to answer well.',
    parameters: {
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
    source: askParentSource,
  },
];
