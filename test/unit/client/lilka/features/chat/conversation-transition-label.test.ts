import { describe, expect, it } from 'bun:test';
import { conversationTransitionLabel, providerFallbackLabel } from '@/client/lilka/features/chat/conversation-transition-label';

describe('conversation transition labels', () => {
  it('formats model and fallback transitions without decorative prefixes', () => {
    expect(
      conversationTransitionLabel({
        id: '1',
        kind: 'model-change',
        from: 'GPT-6 Astra',
        to: 'GPT-5.6 Luna',
        createdAt: new Date(),
      }),
    ).toBe('Model changed from GPT-6 Astra to GPT-5.6 Luna.');

    expect(providerFallbackLabel({ from: 'Primary', to: 'Fallback', providerType: 'model' })).toBe(
      'Model changed from Primary to Fallback.',
    );
  });
});
