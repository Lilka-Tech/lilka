import { describe, expect, it } from 'bun:test';
import { highlightDiffLines } from '@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight';

describe('diff highlighting work budget', () => {
  it('preserves before/after lexical contexts for ordinary source', () => {
    const lines = [
      { type: '-' as const, content: '/* removed comment', oldLineNumber: 1 },
      { type: '+' as const, content: 'const answer = 42;', newLineNumber: 1 },
    ];
    const tokens = highlightDiffLines(lines, 'example.ts');
    expect(tokens[0].some((token) => token.className.includes('comment'))).toBe(true);
    expect(tokens[1].some((token) => token.text === 'const' && token.className.includes('keyword'))).toBe(true);
  });

  it('skips decorative parsing for generated lines without modifying their content', () => {
    const content = 'const answer = '.repeat(1000);
    const lines = [{ type: '+' as const, content, newLineNumber: 1 }];
    expect(highlightDiffLines(lines, 'generated.ts')).toEqual([[]]);
    expect(lines[0].content).toBe(content);
  });

  it('bounds total hunk work even for many individually short lines', () => {
    const lines = Array.from({ length: 4001 }, (_, i) => ({ type: '+' as const, content: `const x${i} = 1;`, newLineNumber: i + 1 }));
    const tokens = highlightDiffLines(lines, 'generated.ts');
    expect(tokens).toHaveLength(lines.length);
    expect(tokens.every((line) => line.length === 0)).toBe(true);
  });
});
