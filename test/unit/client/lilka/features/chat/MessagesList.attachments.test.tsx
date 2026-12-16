import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { MessagesList, semanticMessageContent } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import { useClientDom } from '../../../../../harnesses/client-dom.harness';

const attachment = { id: 'image-1', name: 'image.png', mimeType: 'image/png', size: 100, path: '/tmp/image.png' };

describe('MessagesList attachments', () => {
  useClientDom({ url: 'http://127.0.0.1/' });

  it('keeps pending attachments inside the user bubble, including image-only messages', () => {
    for (const text of ['', 'Look at this image']) {
      const content = semanticMessageContent(text, [attachment]);
      const html = renderToStaticMarkup(<UserMsg text={content} />);
      expect(html).toContain('aria-label="User message"');
      expect(html).toContain('image.png');
      expect(html.indexOf('image.png')).toBeLessThan(html.indexOf('</article>'));
      expect(html).not.toContain('📎');
      expect(html).not.toContain('Message has no visible content');
    }
  });

  it('does not duplicate an attachment already represented by persisted message content', () => {
    const content = [{ type: 'image' as const, name: 'image.png', mediaType: 'image/png', path: '/tmp/image.png', dataUrl: 'data:image/png;base64,aA==' }];
    expect(semanticMessageContent(content, [attachment])).toEqual(content);
    expect(semanticMessageContent(content, [{ ...attachment, path: undefined }])).toEqual(content);
  });

  it('renders the message list attachment exactly once inside the user article', () => {
    const conversation = {
      id: 'conversation',
      kind: 'agent',
      targetName: 'Agent',
      messages: [{ id: 'user', role: 'user', content: '', attachments: [attachment], createdAt: new Date() }],
    } as Parameters<typeof MessagesList>[0]['conversation'];
    const html = renderToStaticMarkup(<MessagesList conversation={conversation} streaming={null} />);
    const userArticle = html.slice(html.indexOf('<article'), html.indexOf('</article>'));
    expect(userArticle).toContain('image.png');
    expect(html).not.toContain('<fieldset');
    expect(html).not.toContain('📎');
    expect(html.match(/>image.png</g)).toHaveLength(1);
  });
});
