import { describe, expect, it } from 'bun:test';
import { resolveChatContextWindow } from '@/client/lilka/features/chat/contextWindowPresentation';

describe('chat context-window presentation', () => {
  const system2 = { id: 'system-2', model: { contextWindow: 32_768 } };

  it('uses the granted advisor model window for a decision-first agent', () => {
    const system1First = {
      id: 'system-1-first',
      model: null,
      toolCallPermissions: [{ kind: 'advisor', advisorAgentId: system2.id }],
    };

    expect(resolveChatContextWindow(system1First, [system1First, system2])).toBe(32_768);
  });

  it('uses the smallest declared window reachable by the composition', () => {
    const direct = {
      id: 'composed',
      model: { contextWindow: 64_000 },
      toolCallPermissions: [{ kind: 'advisor', advisorAgentId: system2.id }],
    };

    expect(resolveChatContextWindow(direct, [direct, system2])).toBe(32_768);
  });

  it('does not invent a model window for a purely decisional agent', () => {
    expect(resolveChatContextWindow({ id: 'system-1-only', model: null }, [system2])).toBeNull();
  });
});
