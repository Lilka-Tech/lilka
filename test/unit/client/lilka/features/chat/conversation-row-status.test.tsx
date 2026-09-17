import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem/ConvItem';

it('shows generation and unread states without relying on hover or color', () => {
  const base = { id: 'a', title: 'A chat', kind: 'agent' as const };
  const generating = renderToStaticMarkup(<ConvItem {...base} generating unread />);
  expect(generating).toContain('data-generating="true"');
  expect(generating).toContain('A chat, Generating');
  expect(generating).not.toContain('Completed · unread');
  const unread = renderToStaticMarkup(<ConvItem {...base} unread />);
  expect(unread).toContain('Completed · unread');
  expect(unread).toContain('data-unread="true"');
  const idle = renderToStaticMarkup(<ConvItem {...base} />);
  expect(idle).not.toContain('lk-conversation-status');
});
