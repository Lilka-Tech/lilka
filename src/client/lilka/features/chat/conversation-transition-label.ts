import { t as uiText } from '@/client/lilka/i18n';
import type { ConversationTransition } from '@/server/shared/types/conversation-transition.type';

type ProviderFallbackEvent = {
  from: string;
  to: string;
  providerType: 'model' | 'acp';
  reason?: string;
};

export function conversationTransitionLabel(transition: ConversationTransition): string {
  switch (transition.kind) {
    case 'agent-switch':
      return uiText('chat.transition.agent.changed', { from: transition.from, to: transition.to });
    case 'model-change':
      return uiText('chat.transition.model.changed', { from: transition.from, to: transition.to });
    case 'acp-mode-change':
      return uiText('chat.transition.mode.changed', { from: transition.from, to: transition.to });
    case 'provider-fallback':
      return providerFallbackLabel({
        from: transition.from,
        to: transition.to,
        providerType: transition.providerType ?? 'model',
        reason: transition.reason,
      });
    default:
      return uiText('chat.transition.generic.changed', { from: transition.from, to: transition.to });
  }
}

export function providerFallbackLabel(input: ProviderFallbackEvent): string {
  if (input.providerType === 'acp') {
    return uiText('chat.transition.provider.fallback.acp', { from: input.from, to: input.to });
  }
  return uiText('chat.transition.provider.fallback.model', { from: input.from, to: input.to });
}

export function conversationTransitionAriaLabel(transition: ConversationTransition): string {
  return conversationTransitionLabel(transition);
}

export function providerFallbackAriaLabel(): string {
  return uiText('components.fallback.used.d3596c');
}
