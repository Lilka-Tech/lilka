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
  return (['reasoning', 'generation', 'coding', 'memory_write'] as const).some((operation) => Boolean(policy.routes[operation]?.engines.length));
}

/** @deprecated Compatibility name; runtime uses capability predicates. */
export function shouldUseSystem1(agent: AgentExecutionConfig): boolean {
  return hasDecisionCapabilities(agent);
}

/** Controller capability, independent from the preset name. Legacy fields are read only at this boundary. */
export function isDecisionLed(agent: AgentExecutionConfig): boolean {
  if (agent.cognitivePolicy) return agent.cognitivePolicy.controller === 'closed';
  return (
    agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY ||
    (agent.executionStrategy === ExecutionStrategy.SYSTEM_1_FIRST && Boolean(agent.decisionModelId) && agent.decisionMode === DecisionMode.AUTHORITY)
  );
}

/** A declared generative route permits that operation; it never implies an unconfigured fallback. */
export function permitsGenerativeExecution(agent: AgentExecutionConfig): boolean {
  if (agent.cognitivePolicy) return agent.cognitivePolicy.controller === 'generative' || permitsOpenExecution(agent.cognitivePolicy);
  return agent.executionStrategy !== ExecutionStrategy.SYSTEM_1_ONLY;
}

export function isDecisionOnly(agent: AgentExecutionConfig): boolean {
  return isDecisionLed(agent) && !permitsGenerativeExecution(agent);
}

export function hasDecisionCapabilities(agent: AgentExecutionConfig): boolean {
  if (agent.cognitivePolicy)
    return (
      isDecisionLed(agent) ||
      Object.entries(agent.cognitivePolicy.routes).some(
        ([operation, route]) =>
          [
            'tool_selection',
            'tool_arguments',
            'memory_selection',
            'knowledge_selection',
            'context_selection',
            'subagent_selection',
            'workflow_transition',
          ].includes(operation) && Boolean(route?.engines.length),
      )
    );
  if (agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY) return Boolean(agent.decisionModelId) && agent.decisionMode === DecisionMode.AUTHORITY;
  return (
    agent.executionStrategy !== ExecutionStrategy.SYSTEM_2_ONLY &&
    Boolean(agent.decisionModelId) &&
    Boolean(agent.decisionMode && agent.decisionMode !== DecisionMode.NONE)
  );
}

export function decisionHasAuthority(agent: AgentExecutionConfig): boolean {
  return agent.cognitivePolicy ? agent.cognitivePolicy.decisionParticipation !== 'shadow' : agent.decisionMode === DecisionMode.AUTHORITY;
}
