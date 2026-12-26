import { RateLimitSwitchPolicy } from '@/server/shared/enums/ai/rate-limit-switch-policy.enum';
import type { ConversationTransition } from '@/server/shared/types/conversation-transition.type';

export type EngineTransitionDescriptor =
  | {
      kind: 'model';
      modelId: string;
      providerName: string;
      credentialId?: string | null;
      label: string;
      available?: boolean;
    }
  | {
      kind: 'acp';
      acpProviderId: string;
      registryId?: string | null;
      continuationKey?: string | null;
      modelSlug?: string | null;
      label: string;
      available?: boolean;
    };

export type ConversationEngineTransitionDecision =
  | { readonly type: 'reuse' }
  | { readonly type: 'switch_model_in_session'; readonly modelSlug: string }
  | { readonly type: 'restart_and_resume'; readonly reason: string }
  | { readonly type: 'create_with_handoff'; readonly reason: string }
  | { readonly type: 'reject'; readonly reason: string };

export function decideConversationEngineTransition(input: {
  readonly current: EngineTransitionDescriptor | null;
  readonly target: EngineTransitionDescriptor;
}): ConversationEngineTransitionDecision {
  if (input.target.available === false) {
    return { type: 'reject', reason: `O destino "${input.target.label}" não está disponível no momento.` };
  }
  if (!input.current) {
    return { type: 'reuse' };
  }

  const { current, target } = input;

  if (current.kind === 'model' && target.kind === 'model') {
    // Native LLM runs own their full message history in SQLite, so model and OAuth
    // account switches continue seamlessly without resetting provider state.
    return { type: 'reuse' };
  }

  if (current.kind === 'acp' && target.kind === 'acp') {
    if (current.acpProviderId === target.acpProviderId) {
      if (target.modelSlug && target.modelSlug !== current.modelSlug) {
        return { type: 'switch_model_in_session', modelSlug: target.modelSlug };
      }
      return { type: 'reuse' };
    }

    const sameRegistry = Boolean(current.registryId && target.registryId && current.registryId === target.registryId);
    const sameContinuation = Boolean(current.continuationKey && target.continuationKey && current.continuationKey === target.continuationKey);
    if (sameRegistry && sameContinuation) {
      return {
        type: 'restart_and_resume',
        reason: `Troca de instância compatível (${current.label} → ${target.label}) com histórico compartilhado.`,
      };
    }

    return {
      type: 'create_with_handoff',
      reason: `Troca de harness ACP (${current.label} → ${target.label}) com handoff de contexto.`,
    };
  }

  return {
    type: 'create_with_handoff',
    reason: `Transição entre motor nativo e ACP (${current.label} → ${target.label}) com handoff de contexto.`,
  };
}

export function classifyConversationTransitionKind(current: EngineTransitionDescriptor, target: EngineTransitionDescriptor): ConversationTransition['kind'] {
  if (current.kind === 'model' && target.kind === 'model') {
    if (current.modelId === target.modelId && current.credentialId !== target.credentialId) {
      return 'account-switch';
    }
    return 'model-change';
  }
  if (current.kind === 'acp' && target.kind === 'acp') {
    if (current.acpProviderId === target.acpProviderId) return 'model-change';
    if (current.registryId && current.registryId === target.registryId) return 'account-switch';
    return 'harness-switch';
  }
  return 'harness-switch';
}

export function resolveEffectiveRateLimitPolicy(
  userSettings?: { rateLimitSwitchPolicy?: RateLimitSwitchPolicy | null } | null,
  agent?: { rateLimitSwitchPolicy?: RateLimitSwitchPolicy | null } | null,
): RateLimitSwitchPolicy {
  return agent?.rateLimitSwitchPolicy ?? userSettings?.rateLimitSwitchPolicy ?? RateLimitSwitchPolicy.MANUAL;
}

export function isRateLimitError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (record.status === 429 || record.statusCode === 429 || record.code === 429) return true;
    if (record.code === 'rate_limit_exceeded' || record.code === 'RESOURCE_EXHAUSTED' || record.code === 'RATE_LIMIT_EXCEEDED') return true;
    if (isRateLimitError(record.cause) || isRateLimitError(record.error) || isRateLimitError(record.response)) return true;
  }
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    message.includes('429') ||
    message.includes('rate limit') ||
    message.includes('too many requests') ||
    message.includes('quota exceeded') ||
    message.includes('usage limit')
  );
}
