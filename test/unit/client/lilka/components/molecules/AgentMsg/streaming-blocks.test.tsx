import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { streamingMarkdownBlocks } from '@/client/lilka/components/molecules/AgentMsg/streaming-markdown-blocks';
import { cachedToolInputSecrets, ToolInputPresentationCache } from '@/client/lilka/components/molecules/AgentMsg/tool-input-presentation-cache';

const html = (source: string) =>
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, source)).replace(/(<\/(?:p|h[1-6]|pre)>)[\r\n]+(?=<)/g, '$1');
test('SC11/SC12 independent completed blocks preserve GFM oracle and remain unchanged on appended lines', () => {
  for (const text of [
    'First paragraph.\n\nSecond paragraph.\n\nTail',
    '## Heading\n\nparagraph\n\nTail',
    '```ts\nconst x=1;\n\nconst y=2;\n```\n\nTail',
    'a **strong** text\n\n😀 tail',
  ]) {
    const { completed, active } = streamingMarkdownBlocks(text);
    expect(completed.length).toBeGreaterThan(0);
    expect([...completed, active].map(html).join('')).toBe(html(text));
    expect(streamingMarkdownBlocks(text + '\nmore text').completed).toEqual(completed);
  }
});
test('SC12 fences split at every frontier and retroactive Markdown keep one region until safe', () => {
  for (const text of ['- one\n\n  two\n\nthree', '[ref]\n\n[ref]: /path', '| a | b |\n| - | - |\n| c | d |', '<div>\n\nhtml\n\n</div>'])
    for (let n = 0; n <= text.length; n++) {
      const part = text.slice(0, n);
      const result = streamingMarkdownBlocks(part);
      expect([...result.completed, result.active].join('')).toBe(part);
    }
  const fence = '```js\nline\n\nother\n```\n\nafter';
  for (let n = 0; n < fence.indexOf('```\n\n') + 3; n++) expect(streamingMarkdownBlocks(fence.slice(0, n)).completed).toHaveLength(0);
});
test('SC11 immutable tool revision avoids stringify/secret parsing across token renders', () => {
  let reads = 0;
  const input = {
    get token() {
      reads++;
      return 'secret-value';
    },
    nested: { value: 'plain' },
  };
  const first = cachedToolInputSecrets(input);
  for (let n = 0; n < 10000; n++) expect(cachedToolInputSecrets(input)).toBe(first);
  expect(reads).toBe(1);
  expect(first).toEqual(['secret-value']);
  expect(cachedToolInputSecrets({ ...input, token: 'revision-2' })).toEqual(['revision-2']);
});

test('SC11 serialized tool input is parsed once per input revision, retired inputs release immediately', () => {
  const cache = new ToolInputPresentationCache();
  const input = '{"token":"synthetic-secret"}';
  const first = cache.read('tool-a', input);
  for (let n = 0; n < 10000; n++) expect(cache.read('tool-a', input)).toBe(first);
  expect(first).toEqual(['synthetic-secret']);
  expect(cache.read('tool-a', '{"token":"changed-secret"}')).toEqual(['changed-secret']);
  cache.retain(new Set());
  expect(cache.read('tool-a', input)).not.toBe(first);
});
