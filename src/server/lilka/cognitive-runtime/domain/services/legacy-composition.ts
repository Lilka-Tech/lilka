import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { parseRuntimeCognitivePolicy } from '@/server/shared/types/cognitive-policy';
import { type CognitivePolicy, CognitivePolicySchema } from '../types/cognitive-policy.types';
import { type CognitivePolicyAgentConfig, resolveCognitivePolicy } from './cognitive-policy';

/** Expand legacy settings once without granting new engines, helpers or decision authority. */
export function migrateLegacyComposition(agent: CognitivePolicyAgentConfig): CognitivePolicy {
  if (agent.cognitivePolicy) return parseRuntimeCognitivePolicy(agent.cognitivePolicy);
  const resolved = resolveCognitivePolicy(agent);
  const policy = resolved.policy;
  for (const operation of ['reasoning', 'coding', 'memory_write'] as const) delete policy.routes[operation];
  if (policy.controller === 'generative') {
    // Old generative agents did not expose independent reasoning/coding/generation model tools.
    for (const operation of ['reasoning', 'generation', 'coding', 'memory_write'] as const) delete policy.routes[operation];
  }
  if (resolved.decisionMode === DecisionMode.SHADOW) policy.decisionParticipation = 'shadow';
  // The old transport owns its loop, so preserve that factual controller instead of a misleading label.
  if (policy.preset === ExecutionStrategy.SYSTEM_1_FIRST && policy.routes.loop?.engines[0]?.kind === 'acp') policy.controller = 'generative';
  return CognitivePolicySchema.parse(policy);
}

/** Mutation boundary for clients which still send the former execution fields. */
export function compositionFromMutation(mutation: object, current?: CognitivePolicyAgentConfig): CognitivePolicy {
  const data = mutation as Record<string, unknown>;
  if (data.cognitivePolicy) return CognitivePolicySchema.parse(data.cognitivePolicy);
  const legacy = { ...current, ...data, cognitivePolicy: null } as CognitivePolicyAgentConfig;
  if ('modelId' in data) legacy.model = data.modelId ? { id: String(data.modelId) } : null;
  if ('acpProviderId' in data) legacy.acpProvider = data.acpProviderId ? { id: String(data.acpProviderId) } : null;
  return migrateLegacyComposition(legacy);
}
