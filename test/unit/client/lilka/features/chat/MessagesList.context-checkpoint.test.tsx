import { describe, expect, it } from 'bun:test';
import { renderWithProviders, useClientDom } from '../../../../../harnesses/client-dom.harness';

describe('MessagesList context checkpoints', () => {
  useClientDom({ url: 'http://127.0.0.1/' });

  it('renders a collapsible checkpoint after the last compacted message without duplicating a live event', async () => {
    const { MessagesList } = await import('@/client/lilka/features/chat/components/MessagesList/MessagesList');
    const checkpoint = {
      id: 'checkpoint-1',
      version: 1,
      summary: 'Resumo efetivamente enviado',
      createdAt: '2026-08-30T12:00:00.000Z',
      sourceMessageIds: ['m-1'],
      sourceMessageCount: 1,
      coveredUntilMessageId: 'm-1',
      tokensBefore: 100,
      summaryTokens: 10,
      retainedTokens: 20,
      tokensAfter: 30,
      fallbackUsed: true,
      backend: 'acp' as const,
      continuity: 'not_retransmitted' as const,
    };
    const conversation = {
      id: 'conversation-1',
      title: 'Context test',
      kind: 'agent',
      surface: 'chat',
      targetName: 'Agent',
      createdAt: new Date(),
      updatedAt: new Date(),
      messages: [
        { id: 'm-1', role: 'user', content: 'mensagem antiga', createdAt: new Date('2026-08-30T11:00:00.000Z') },
        { id: 'm-2', role: 'assistant', content: 'mensagem preservada', createdAt: new Date('2026-08-30T11:30:00.000Z') },
      ],
      contextCheckpoints: [{ ...checkpoint, createdAt: new Date(checkpoint.createdAt) }],
      transitions: [],
    } as any;
    const streaming = {
      text: '',
      toolCalls: [],
      parts: [
        {
          type: 'activity' as const,
          activity: {
            id: 'mid-generation-1',
            kind: 'context-compaction' as const,
            status: 'done' as const,
            scope: 'mid-generation' as const,
            iteration: 1,
            summary: 'Resumo mid-generation',
            fallbackUsed: false,
          },
        },
      ],
      agencySteps: [],
      fallbackEvents: [],
      contextCheckpoints: [checkpoint],
    };

    const view = await renderWithProviders(<MessagesList conversation={conversation} streaming={streaming} />, { strictTrpc: false });
    const html = view.container.innerHTML;

    expect(html.match(/>Summarized context</g)).toHaveLength(1);
    expect(view.container.textContent).toContain('Resumo efetivamente enviado');
    expect(view.container.textContent).toContain('Lilka did not resend the previous messages');
    expect(html.indexOf('mensagem antiga')).toBeLessThan(html.indexOf('Summarized context'));
    expect(html.indexOf('Summarized context')).toBeLessThan(html.indexOf('mensagem preservada'));
    const openDetails = [...view.container.querySelectorAll('details')].find((el) => el.hasAttribute('open'));
    expect(openDetails).toBeDefined();
    expect(openDetails?.textContent).toContain('Resumo efetivamente enviado');
  });
});
