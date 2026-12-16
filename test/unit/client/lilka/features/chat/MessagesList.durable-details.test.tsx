import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import { useClientDom } from '../../../../../harnesses/client-dom.harness';

describe('MessagesList durable details removal', () => {
  useClientDom({ url: 'http://127.0.0.1/' });

  it('never renders View original document or data-durable-message-detail on chat messages even when presentation metadata is present', () => {
    const conversation = {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Clean chat bubbles',
      kind: 'agent',
      surface: 'chat',
      targetName: 'Agent',
      createdAt: new Date(),
      updatedAt: new Date(),
      messages: [
        {
          id: '00000000-0000-4000-8000-000000000010',
          role: 'user',
          content: 'Explain the bug',
          createdAt: new Date('2026-12-16T10:00:00.000Z'),
          presentation: { detailAvailable: true, originalBytes: 37706, reason: 'page-budget' },
        },
        {
          id: '00000000-0000-4000-8000-000000000011',
          role: 'assistant',
          content: 'Here is the clean assistant reply.',
          lifecycleStatus: 'completed',
          createdAt: new Date('2026-12-16T10:00:02.000Z'),
          streamParts: [{ type: 'text-delta', text: 'Here is the clean assistant reply.' }],
          presentation: { detailAvailable: true, originalBytes: 37706, reason: 'page-budget' },
        },
      ],
      contextCheckpoints: [],
      transitions: [],
    } as any;

    const html = renderToStaticMarkup(<MessagesList conversation={conversation} streaming={null} />);

    expect(html).toContain('Explain the bug');
    expect(html).toContain('Here is the clean assistant reply.');
    expect(html).not.toContain('data-durable-message-detail');
    expect(html).not.toContain('View original document');
    expect(html).not.toContain('Ver documento original');
    expect(html).not.toContain('37706 bytes');
  });
});
