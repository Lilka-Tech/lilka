import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { CognitivePolicy } from '../types/cognitive-policy.types';

type AgentExecutionConfig = {
  cognitivePolicy?: CognitivePolicy | null;
  executionStrategy?: ExecutionStrategy | null;
  decisionModelId?: string | null;
  decisionMode?: DecisionMode | null;
};

/** Resolve legacy settings without mutating the persisted strategy or activating a backend. */
export function resolveExecutionStrategy(agent: AgentExecutionConfig): ExecutionStrategy {
  if (agent.cognitivePolicy) {
    if (agent.cognitivePolicy.controller === 'closed') {
      return permitsOpenExecution(agent.cognitivePolicy) ? ExecutionStrategy.SYSTEM_1_FIRST : ExecutionStrategy.SYSTEM_1_ONLY;
    }
    return Object.keys(agent.cognitivePolicy.routes).some((operation) =>
      [
        'tool_selection',
        'tool_arguments',
        'memory_selection',
        'knowledge_selection',
        'context_selection',
        'subagent_selection',
        'workflow_transition',
      ].includes(operation),
    )
      ? ExecutionStrategy.SYSTEM_2_FIRST
      : ExecutionStrategy.SYSTEM_2_ONLY;
  }
  if (agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY) {
    return ExecutionStrategy.SYSTEM_1_ONLY;
  }
  if (
    agent.executionStrategy === ExecutionStrategy.SYSTEM_2_ONLY ||
    !agent.decisionModelId ||
    !agent.decisionMode ||
    agent.decisionMode === DecisionMode.NONE
  ) {
    return ExecutionStrategy.SYSTEM_2_ONLY;
  }
  if (agent.executionStrategy === ExecutionStrategy.SYSTEM_1_FIRST && agent.decisionMode === DecisionMode.AUTHORITY) {
    return ExecutionStrategy.SYSTEM_1_FIRST;
  }
  return ExecutionStrategy.SYSTEM_2_FIRST;
}

/** Only configured executable routes lift the closed-controller generation boundary. */
export function permitsOpenExecution(policy: CognitivePolicy): boolean {
  if (policy.routes.generation?.engines.length) return true;
  return Object.entries(policy.routes).some(
    ([operation, route]) => operation !== 'memory_write' && route?.engines.length && route.escalateTo && policy.routes[route.escalateTo]?.engines.length,
  );
}

export function shouldUseSystem1(agent: AgentExecutionConfig): boolean {
  if (agent.cognitivePolicy) return agent.cognitivePolicy.controller === 'closed' || resolveExecutionStrategy(agent) === ExecutionStrategy.SYSTEM_2_FIRST;
  const strategy = resolveExecutionStrategy(agent);
  if (strategy === ExecutionStrategy.SYSTEM_1_ONLY) {
    return Boolean(agent.decisionModelId) && agent.decisionMode === DecisionMode.AUTHORITY;
  }
  return strategy !== ExecutionStrategy.SYSTEM_2_ONLY;
}
