import { expect, test } from 'bun:test';
import { createAtomBlockMarkdownSpec, createInlineMarkdownSpec } from '@tiptap/core';

// GHSA-j95f-988m-3j2f: complete tokens with attribute-like text must not
// monopolize the editor's event loop through quadratic backtracking.
const cases = [
  {
    name: 'block',
    tokenizer: createAtomBlockMarkdownSpec({ nodeName: 'probe' }).markdownTokenizer,
    source: `:::probe {${'__QUOTED_0'.repeat(2048)}__QUOTED_0__} :::\n`,
  },
  { name: 'inline', tokenizer: createInlineMarkdownSpec({ nodeName: 'probe', selfClosing: true }).markdownTokenizer, source: `[probe ${'0'.repeat(32768)}]` },
];
for (const { name, tokenizer, source } of cases) {
  test(`${name} Markdown attributes remain bounded for repeated non-matching keys`, () => {
    const start = performance.now();
    const result = tokenizer.tokenize(source, [], {} as never);
    const elapsed = performance.now() - start;
    expect(result?.type).toBe('probe');
    // Fixed parser takes single-digit milliseconds; allow substantial CI jitter.
    expect(elapsed).toBeLessThan(500);
  });
}
