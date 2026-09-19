import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

type AgentExecutionConfig = {
  executionStrategy?: ExecutionStrategy | null;
  decisionModelId?: string | null;
  decisionMode?: DecisionMode | null;
};

/** Resolve legacy settings without mutating the persisted strategy or activating a backend. */
export function resolveExecutionStrategy(agent: AgentExecutionConfig): ExecutionStrategy {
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

export function shouldUseSystem1(agent: AgentExecutionConfig): boolean {
  const strategy = resolveExecutionStrategy(agent);
  if (strategy === ExecutionStrategy.SYSTEM_1_ONLY) {
    return Boolean(agent.decisionModelId) && agent.decisionMode === DecisionMode.AUTHORITY;
  }
  return strategy !== ExecutionStrategy.SYSTEM_2_ONLY;
}
