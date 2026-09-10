import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

/**
 * `ask_advisor` lets the current agent consult another already-configured agent for a
 * one-shot answer (advice/support), similar to Claude Code's advisor pattern. The advisor
 * runs with its OWN system prompt, model, and granted tools, inheriting the current
 * project context so it can inspect files/code while advising.
 *
 * This is a regular, assignable tool (group `ai`) governed by tool permissions, and — when
 * a caller configures `advisorAgentIds` — by a per-agent advisor allow-list. It is executed
 * like a subagent tool (intercepted in the generation stream) because it runs another LLM turn.
 */
export const AdvisorTools: Record<string, ToolDefinition> = {
  ask_advisor: {
    name: 'ask_advisor',
    description:
      'Consult another configured agent (an "advisor") for a single, self-contained question and get one synchronous answer back. ' +
      'Use this to get a second opinion, domain expertise, a design review, or help resolving a doubt from a specialist agent. ' +
      'The advisor runs as an independent one-shot LLM turn using its own system prompt, model, and tools, and inherits the current project context. ' +
      'Because it is ONE-SHOT (no follow-up turn), include ALL context the advisor needs directly in `question`: the goal, relevant facts, constraints, and exactly what you want back. ' +
      'Identify the advisor by `advisorId` (preferred) or by `advisorName`. Discover available agents with `list_agents`.',
    group: 'ai',
    parametersSchema: {
      type: 'object',
      properties: {
        advisorId: {
          type: 'string',
          description: 'UUID of the advisor agent to consult. Preferred over advisorName. Find it via list_agents.',
        },
        advisorName: {
          type: 'string',
          description: 'Exact name of the advisor agent to consult. Used only when advisorId is not provided. Must match a single existing agent.',
        },
        question: {
          type: 'string',
          description:
            'The full, self-contained question or request for the advisor. Include all necessary context, constraints, and the expected form of the answer, since the advisor answers in a single turn with no follow-up.',
        },
        context: {
          type: 'string',
          description: 'Optional extra background (code snippets, prior decisions, error output) to help the advisor answer accurately.',
        },
      },
      required: ['question'],
    },
  },
};
