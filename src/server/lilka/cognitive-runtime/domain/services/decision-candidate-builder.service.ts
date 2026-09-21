import { createHash } from 'node:crypto';
import {
  choiceOptions,
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type DecisionDomain,
  type DecisionSpace,
  MEMORY_ACTION_IGNORE,
  MEMORY_ACTION_MERGE,
  MEMORY_ACTION_SEARCH,
  MEMORY_ACTION_STORE,
  MEMORY_ACTION_UPDATE,
  ROUTING_ACTION_DELEGATE,
  ROUTING_ACTION_DONE,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  ROUTING_ACTION_UNSUPPORTED,
  type RuntimeStateSnapshot,
  SUBAGENT_STRATEGY_PARALLEL,
  SUBAGENT_STRATEGY_SEQUENTIAL,
  WORKFLOW_TRANSITION_SYSTEM_2,
} from '../types/decision.types';
import { ArgumentClassificationService } from './argument-classification.service';

const SYSTEM_2_OPTION = {
  id: ROUTING_ACTION_SYSTEM_2,
  label: 'Escalate to generative model',
  kind: 'escalation',
};

export class DecisionCandidateBuilderService {
  private readonly argumentClassification = new ArgumentClassificationService();

  build(domain: DecisionDomain, state: RuntimeStateSnapshot, context?: { selectedToolName?: string }): DecisionSpace {
    switch (domain) {
      case DECISION_DOMAIN_TOOL_ROUTING:
        return this.buildToolRoutingSpace(state);
      case DECISION_DOMAIN_TOOL_ARGS_CLOSED:
        return this.buildClosedArgsSpace(state, context?.selectedToolName);
      case DECISION_DOMAIN_SUBAGENT_ROUTING:
        return this.buildSubagentRoutingSpace(state);
      case DECISION_DOMAIN_MEMORY_ROUTING:
        return this.buildMemoryRoutingSpace(state);
      case DECISION_DOMAIN_KNOWLEDGE_GATE:
        return this.buildKnowledgeGateSpace(state);
      case DECISION_DOMAIN_WORKFLOW_TRANSITION:
        return this.buildWorkflowTransitionSpace(state);
      default:
        return this.buildToolRoutingSpace(state);
    }
  }

  buildToolRoutingSpace(state: RuntimeStateSnapshot): DecisionSpace {
    const toolOptions = state.availableTools
      .filter((tool) => tool.selectionPath !== 'delegation')
      .map((tool) => ({
        id: `tool:${tool.name}`,
        label: tool.name,
        kind: 'tool',
        metadata: {
          toolName: tool.name,
          description: tool.description,
          ...(state.constraints?.allowSystem2 === false && state.toolArgumentSchemas?.[tool.name]
            ? {
                openArgumentNames: this.argumentClassification.openRequiredParameters(state.toolArgumentSchemas[tool.name]),
              }
            : {}),
        },
      }));

    const routingOptions = [
      ...(toolOptions.length
        ? [
            {
              id: ROUTING_ACTION_INVOKE_TOOL,
              label: 'Invoke a tool',
              kind: 'routing_action',
            },
          ]
        : []),
      ...(state.availableAgents?.length &&
      state.availableTools.some((tool) => tool.selectionPath === 'delegation' || ['spawn_subagent', 'spawn_team', 'ask_advisor'].includes(tool.name))
        ? [
            {
              id: ROUTING_ACTION_DELEGATE,
              label: 'Delegate to subagents',
              kind: 'routing_action',
            },
          ]
        : []),
      {
        id: ROUTING_ACTION_SYSTEM_2,
        label: 'Deliberate with generative model',
        kind: 'routing_action',
      },
      ...(state.constraints?.allowCompletion !== false
        ? [
            {
              id: ROUTING_ACTION_DONE,
              label: 'Task complete',
              kind: 'routing_action',
            },
          ]
        : []),
    ];

    const questions = [
      {
        id: 'routing_action',
        instruction: 'What should the runtime do next given the goal and available capabilities?',
        kind: 'choice' as const,
        options: routingOptions,
      },
      {
        id: 'tool_choice',
        instruction: 'If invoking a tool, which authorized tool best advances the goal?',
        kind: 'choice' as const,
        options: toolOptions,
        speculative: true,
        parentQuestionId: 'routing_action',
        parentOptionId: ROUTING_ACTION_INVOKE_TOOL,
      },
    ];

    return this.finalizeSpace(
      DECISION_DOMAIN_TOOL_ROUTING,
      state,
      questions.filter((question) => question.options.length > 0),
    );
  }

  buildClosedArgsSpace(state: RuntimeStateSnapshot, selectedToolName?: string): DecisionSpace {
    const schema = selectedToolName ? state.toolArgumentSchemas?.[selectedToolName] : undefined;
    const closedParams = schema ? this.argumentClassification.classifyToolParameters(schema).filter((param) => param.closed) : [];

    const questions: DecisionSpace['questions'] = closedParams.map((param) => ({
      id: `arg:${param.name}`,
      instruction: `Select value for closed parameter ${param.name}`,
      kind: 'choice' as const,
      options: [
        ...(param.values ?? param.enumValues ?? []).map((value, index, values) => ({
          id: values.filter((item) => String(item) === String(value)).length > 1 ? `value:${index}:${JSON.stringify(value)}` : `value:${String(value)}`,
          label: String(value),
          kind: 'arg_value',
          metadata: { value },
        })),
        SYSTEM_2_OPTION,
      ],
      speculative: true,
      parentQuestionId: 'tool_choice',
      parentOptionId: selectedToolName ? `tool:${selectedToolName}` : undefined,
    }));

    if (questions.length === 0) {
      questions.push({
        id: 'closed_args',
        instruction: 'No closed parameters for selected tool',
        kind: 'choice' as const,
        options: [SYSTEM_2_OPTION],
      });
    }

    return this.finalizeSpace(DECISION_DOMAIN_TOOL_ARGS_CLOSED, state, questions);
  }

  buildSubagentRoutingSpace(state: RuntimeStateSnapshot): DecisionSpace {
    const agents = state.availableAgents ?? [];
    const agentOptions = agents.map((agent) => ({
      id: `agent:${agent.agentId}`,
      label: agent.name,
      kind: 'subagent',
      metadata: { agentId: agent.agentId, ...(agent.description ? { description: agent.description } : {}) },
    }));

    const maxCount = Math.min(agents.length, Math.max(0, Math.floor(state.constraints?.maxParallelSubagents ?? 3)));
    const questions: DecisionSpace['questions'] = [
      {
        id: 'subagent_strategy',
        instruction: 'Should subagents run in parallel or sequentially?',
        kind: 'choice',
        options:
          maxCount > 0
            ? [
                {
                  id: SUBAGENT_STRATEGY_PARALLEL,
                  label: 'Parallel',
                  kind: 'strategy',
                },
                {
                  id: SUBAGENT_STRATEGY_SEQUENTIAL,
                  label: 'Sequential',
                  kind: 'strategy',
                },
                SYSTEM_2_OPTION,
              ]
            : [SYSTEM_2_OPTION],
      },
      {
        id: 'subagent_count',
        instruction: 'How many distinct authorized subagents should execute?',
        kind: 'choice',
        options: [
          ...Array.from({ length: maxCount }, (_, index) => ({
            id: `count:${index + 1}`,
            label: String(index + 1),
            kind: 'subagent_count',
            metadata: { count: index + 1 },
          })),
          SYSTEM_2_OPTION,
        ],
      },
      {
        id: 'subagent_choice',
        instruction: 'Which authorized subagent should execute first?',
        kind: 'choice',
        options: maxCount > 0 ? [...agentOptions, SYSTEM_2_OPTION] : [SYSTEM_2_OPTION],
      },
    ];
    // Every branch uses the existing single-parent choice contract; backends need no multi-select API.
    for (let count = 2; count <= maxCount; count += 1) {
      for (let slot = 2; slot <= count; slot += 1)
        questions.push({
          id: `subagent_choice:${count}:${slot}`,
          instruction: `For ${count} subagents, select distinct authorized subagent ${slot}.`,
          kind: 'choice',
          options: [...agentOptions, SYSTEM_2_OPTION],
          speculative: true,
          parentQuestionId: 'subagent_count',
          parentOptionId: `count:${count}`,
        });
    }

    return this.finalizeSpace(DECISION_DOMAIN_SUBAGENT_ROUTING, state, questions);
  }

  buildMemoryRoutingSpace(state: RuntimeStateSnapshot): DecisionSpace {
    const authorizedScopes = (state.memoryCandidates ?? []).filter((item) => item.authorized);
    if (authorizedScopes.some((scope) => scope.entries !== undefined)) {
      return this.finalizeSpace(
        DECISION_DOMAIN_MEMORY_ROUTING,
        state,
        authorizedScopes.flatMap((scope) =>
          (scope.entries ?? []).map((entry) => ({
            id: `memory_entry:${entry.id}`,
            instruction: `Include retrieved ${scope.scope} memory ${entry.title}?`,
            kind: 'choice' as const,
            options: [
              {
                id: `memory:${entry.id}`,
                label: entry.title,
                kind: 'memory_entry',
                metadata: { scope: scope.scope, summary: entry.summary },
              },
              {
                id: MEMORY_ACTION_IGNORE,
                label: 'Exclude this memory',
                kind: 'gate',
              },
              SYSTEM_2_OPTION,
            ],
          })),
        ),
      );
    }
    const scopeOptions = authorizedScopes.map((item) => ({
      id: `scope:${item.scope}`,
      label: item.scope,
      kind: 'memory_scope',
    }));

    const questions = [
      {
        id: 'memory_action',
        instruction: 'Which memory operation should run?',
        kind: 'choice' as const,
        options: [
          ...[
            {
              id: MEMORY_ACTION_SEARCH,
              label: 'Search memory',
              kind: 'memory_action',
            },
            {
              id: MEMORY_ACTION_STORE,
              label: 'Store memory',
              kind: 'memory_action',
            },
            {
              id: MEMORY_ACTION_UPDATE,
              label: 'Update memory',
              kind: 'memory_action',
            },
            {
              id: MEMORY_ACTION_MERGE,
              label: 'Merge memory',
              kind: 'memory_action',
            },
          ].filter((action) => authorizedScopes.some((scope) => (scope.actions ?? [MEMORY_ACTION_SEARCH]).includes(action.id as typeof MEMORY_ACTION_SEARCH))),
          {
            id: MEMORY_ACTION_IGNORE,
            label: 'Ignore memory',
            kind: 'memory_action',
          },
          SYSTEM_2_OPTION,
        ],
      },
      {
        id: 'memory_scope',
        instruction: 'Which authorized memory scope applies?',
        kind: 'choice' as const,
        options: scopeOptions.length > 0 ? [...scopeOptions, SYSTEM_2_OPTION] : [SYSTEM_2_OPTION],
        speculative: true,
      },
    ];

    return this.finalizeSpace(DECISION_DOMAIN_MEMORY_ROUTING, state, questions);
  }

  buildKnowledgeGateSpace(state: RuntimeStateSnapshot): DecisionSpace {
    const chunks = state.knowledgeCandidates ?? [];
    const chunkOptions = chunks.map((chunk) => ({
      id: `chunk:${chunk.chunkId}`,
      label: chunk.sourceTitle ?? chunk.chunkId,
      kind: 'knowledge_chunk',
      metadata: { chunkId: chunk.chunkId, score: chunk.score, ...(chunk.summary ? { summary: chunk.summary } : {}) },
    }));

    const questions: DecisionSpace['questions'] =
      chunks.length > 1
        ? chunkOptions.map((chunk) => ({
            id: `knowledge_chunk:${chunk.id.slice(6)}`,
            instruction: `Include retrieved context ${chunk.label}?`,
            kind: 'choice',
            options: [
              chunk,
              {
                id: MEMORY_ACTION_IGNORE,
                label: 'Exclude this chunk',
                kind: 'gate',
              },
              SYSTEM_2_OPTION,
            ],
          }))
        : [
            {
              id: 'knowledge_gate',
              instruction: 'Which retrieved knowledge chunks should enter context?',
              kind: 'choice',
              options:
                chunkOptions.length > 0
                  ? [
                      ...chunkOptions,
                      {
                        id: MEMORY_ACTION_IGNORE,
                        label: 'Include none',
                        kind: 'gate',
                      },
                      SYSTEM_2_OPTION,
                    ]
                  : [SYSTEM_2_OPTION],
            },
          ];

    return this.finalizeSpace(DECISION_DOMAIN_KNOWLEDGE_GATE, state, questions);
  }

  buildWorkflowTransitionSpace(state: RuntimeStateSnapshot): DecisionSpace {
    const transitions = state.workflowTransitions ?? [];
    const transitionOptions = transitions.map((transition) => ({
      id: transition.targetStepId ? `step:${transition.targetStepId}` : transition.kind,
      label: transition.label,
      kind: 'workflow_transition',
      metadata: {
        kind: transition.kind,
        targetStepId: transition.targetStepId,
      },
    }));

    const questions = [
      {
        id: 'workflow_transition',
        instruction: 'Which legal workflow transition should run next?',
        kind: 'choice' as const,
        options: [
          ...transitionOptions,
          {
            id: WORKFLOW_TRANSITION_SYSTEM_2,
            label: 'Generative deliberation',
            kind: 'workflow_escalation',
          },
        ],
      },
    ];

    return this.finalizeSpace(DECISION_DOMAIN_WORKFLOW_TRANSITION, state, questions);
  }

  private finalizeSpace(domain: DecisionDomain, state: RuntimeStateSnapshot, inputQuestions: DecisionSpace['questions']): DecisionSpace {
    const questions =
      state.constraints?.allowSystem2 === false
        ? inputQuestions.map((question) => ({
            ...question,
            options: choiceOptions(question)
              .map((option) =>
                option.id === ROUTING_ACTION_SYSTEM_2 || option.metadata?.kind === WORKFLOW_TRANSITION_SYSTEM_2
                  ? {
                      id: ROUTING_ACTION_UNSUPPORTED,
                      label: 'Cannot continue within the closed action space',
                      kind: 'escalation',
                    }
                  : option,
              )
              .filter((option, index, options) => options.findIndex((candidate) => candidate.id === option.id) === index),
          }))
        : inputQuestions;
    const candidateSetVersion = createHash('sha256')
      .update(JSON.stringify({ domain, stateVersion: state.stateVersion, questions }))
      .digest('hex')
      .slice(0, 16);

    return { domain, candidateSetVersion, questions };
  }
}
