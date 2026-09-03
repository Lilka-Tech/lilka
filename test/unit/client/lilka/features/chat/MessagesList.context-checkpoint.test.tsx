import { describe, expect, it, mock } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('@/client/lilka/components/molecules/StreamingIndicator', () => ({ StreamingIndicator: () => null }));

import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';

describe('MessagesList context checkpoints', () => {
  it('renders a collapsible checkpoint after the last compacted message without duplicating a live event', () => {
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
    } as any;
    const streaming = {
      text: '',
      toolCalls: [],
      parts: [
        {
          type: 'activity',
          activity: {
            id: 'mid-generation-1',
            kind: 'context-compaction',
            status: 'done',
            scope: 'mid-generation',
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

    const html = renderToStaticMarkup(<MessagesList conversation={conversation} streaming={streaming} />);

    expect(html.match(/>Contexto resumido</g)).toHaveLength(1);
    expect(html).toContain('Resumo efetivamente enviado');
    expect(html).toContain('sessão ACP permaneceu ativa');
    expect(html.indexOf('mensagem antiga')).toBeLessThan(html.indexOf('Contexto resumido'));
    expect(html.indexOf('Contexto resumido')).toBeLessThan(html.indexOf('mensagem preservada'));
    expect(html).toContain('<details open=""');
    expect(html).toContain('Contexto resumido pelo modelo');
    expect(html).toContain('Resumo mid-generation');
  });
});
