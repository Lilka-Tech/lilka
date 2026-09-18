import { createHash } from 'node:crypto';
import {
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
  SUBAGENT_STRATEGY_PARALLEL,
  SUBAGENT_STRATEGY_SEQUENTIAL,
  type RuntimeStateSnapshot,
  WORKFLOW_TRANSITION_ASK_HUMAN,
  WORKFLOW_TRANSITION_CONTINUE,
  WORKFLOW_TRANSITION_DONE,
  WORKFLOW_TRANSITION_SYSTEM_2,
} from '../types/decision.types';
import { ArgumentClassificationService } from './argument-classification.service';

const SYSTEM_2_OPTION = { id: ROUTING_ACTION_SYSTEM_2, label: 'Escalate to generative model', kind: 'escalation' };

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
    const toolOptions = state.availableTools.map((tool) => ({
      id: `tool:${tool.name}`,
      label: tool.name,
      kind: 'tool',
      metadata: { toolName: tool.name, description: tool.description },
    }));

    const routingOptions = [
      { id: ROUTING_ACTION_INVOKE_TOOL, label: 'Invoke a tool', kind: 'routing_action' },
      { id: ROUTING_ACTION_DELEGATE, label: 'Delegate to subagents', kind: 'routing_action' },
      { id: ROUTING_ACTION_SYSTEM_2, label: 'Deliberate with generative model', kind: 'routing_action' },
      { id: ROUTING_ACTION_DONE, label: 'Task complete', kind: 'routing_action' },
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

    return this.finalizeSpace(DECISION_DOMAIN_TOOL_ROUTING, state, questions);
  }

  buildClosedArgsSpace(state: RuntimeStateSnapshot, selectedToolName?: string): DecisionSpace {
    const schema = selectedToolName ? state.toolArgumentSchemas?.[selectedToolName] : undefined;
    const closedParams = schema ? this.argumentClassification.classifyToolParameters(schema).filter((param) => param.closed) : [];

    const questions: DecisionSpace['questions'] = closedParams.map((param) => ({
      id: `arg:${param.name}`,
      instruction: `Select value for closed parameter ${param.name}`,
      kind: 'choice' as const,
      options: [
        ...(param.enumValues ?? []).map((value) => ({ id: `value:${value}`, label: value, kind: 'arg_value' })),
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
      metadata: { agentId: agent.agentId },
    }));

    const questions = [
      {
        id: 'subagent_strategy',
        instruction: 'Should subagents run in parallel or sequentially?',
        kind: 'choice' as const,
        options: [
          { id: SUBAGENT_STRATEGY_PARALLEL, label: 'Parallel', kind: 'strategy' },
          { id: SUBAGENT_STRATEGY_SEQUENTIAL, label: 'Sequential', kind: 'strategy' },
          SYSTEM_2_OPTION,
        ],
      },
      {
        id: 'subagent_choice',
        instruction: 'Which authorized subagent should execute?',
        kind: 'choice' as const,
        options: agentOptions.length > 0 ? [...agentOptions, SYSTEM_2_OPTION] : [SYSTEM_2_OPTION],
      },
    ];

    return this.finalizeSpace(DECISION_DOMAIN_SUBAGENT_ROUTING, state, questions);
  }

  buildMemoryRoutingSpace(state: RuntimeStateSnapshot): DecisionSpace {
    const authorizedScopes = (state.memoryCandidates ?? []).filter((item) => item.authorized);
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
          { id: MEMORY_ACTION_SEARCH, label: 'Search memory', kind: 'memory_action' },
          { id: MEMORY_ACTION_STORE, label: 'Store memory', kind: 'memory_action' },
          { id: MEMORY_ACTION_UPDATE, label: 'Update memory', kind: 'memory_action' },
          { id: MEMORY_ACTION_MERGE, label: 'Merge memory', kind: 'memory_action' },
          { id: MEMORY_ACTION_IGNORE, label: 'Ignore memory', kind: 'memory_action' },
          SYSTEM_2_OPTION,
        ],
      },
      {
        id: 'memory_scope',
        instruction: 'Which authorized memory scope applies?',
        kind: 'choice' as const,
        options: scopeOptions.length > 0 ? [...scopeOptions, SYSTEM_2_OPTION] : [SYSTEM_2_OPTION],
        speculative: true,
        parentQuestionId: 'memory_action',
        parentOptionId: MEMORY_ACTION_SEARCH,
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
      metadata: { chunkId: chunk.chunkId, score: chunk.score },
    }));

    const questions = [
      {
        id: 'knowledge_gate',
        instruction: 'Which retrieved knowledge chunks should enter generative context?',
        kind: 'choice' as const,
        options: chunkOptions.length > 0 ? [...chunkOptions, { id: MEMORY_ACTION_IGNORE, label: 'Include none', kind: 'gate' }, SYSTEM_2_OPTION] : [SYSTEM_2_OPTION],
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
      metadata: { kind: transition.kind, targetStepId: transition.targetStepId },
    }));

    const questions = [
      {
        id: 'workflow_transition',
        instruction: 'Which legal workflow transition should run next?',
        kind: 'choice' as const,
        options: [
          ...transitionOptions,
          { id: WORKFLOW_TRANSITION_ASK_HUMAN, label: 'Ask human', kind: 'workflow_escalation' },
          { id: WORKFLOW_TRANSITION_CONTINUE, label: 'Continue default', kind: 'workflow_escalation' },
          { id: WORKFLOW_TRANSITION_DONE, label: 'Mark step done', kind: 'workflow_escalation' },
          { id: WORKFLOW_TRANSITION_SYSTEM_2, label: 'Generative deliberation', kind: 'workflow_escalation' },
        ],
      },
    ];

    return this.finalizeSpace(DECISION_DOMAIN_WORKFLOW_TRANSITION, state, questions);
  }

  private finalizeSpace(domain: DecisionDomain, state: RuntimeStateSnapshot, questions: DecisionSpace['questions']): DecisionSpace {
    const candidateSetVersion = createHash('sha256')
      .update(JSON.stringify({ domain, stateVersion: state.stateVersion, questions }))
      .digest('hex')
      .slice(0, 16);

    return { domain, candidateSetVersion, questions };
  }
}
