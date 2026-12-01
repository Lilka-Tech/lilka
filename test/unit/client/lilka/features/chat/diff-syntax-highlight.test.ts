import { describe, expect, it } from 'bun:test';
import { highlightDiffLines } from '@/client/lilka/features/chat/components/ChangesPanel/diffSyntaxHighlight';
import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';

const added = (content: string): DiffLine => ({ type: '+', content });

describe('diff syntax highlighting', () => {
  it('highlights TypeScript tokens while preserving exact whitespace and offsets', () => {
    const source = '\tconst greeting = "Olá 👋"; // comment';
    const [tokens] = highlightDiffLines([added(source)], 'src/example.ts');
    expect(tokens.map((token) => token.text).join('')).toBe(source);
    expect(tokens.find((token) => token.text === 'const')?.className).toContain('hljs-keyword');
    expect(tokens.find((token) => token.text.includes('Olá'))?.className).toContain('hljs-string');
    for (const token of tokens) expect(source.slice(token.start, token.end)).toBe(token.text);
  });

  it('keeps multiline comment state independently for removed and added code', () => {
    const lines: DiffLine[] = [
      { type: '-', content: '/* removed comment' },
      added('const answer = 42;'),
      { type: '-', content: 'still a comment */' },
      { type: ' ', content: 'const next = true;' },
    ];
    const tokens = highlightDiffLines(lines, 'example.js');
    expect(tokens[0][0].className).toContain('hljs-comment');
    expect(tokens[2][0].className).toContain('hljs-comment');
    expect(tokens[1].find((token) => token.text === 'const')?.className).toContain('hljs-keyword');
    expect(tokens[3].find((token) => token.text === 'const')?.className).toContain('hljs-keyword');
    tokens.forEach((line, index) => {
      expect(line.map((token) => token.text).join('')).toBe(lines[index].content);
    });
  });

  it('preserves empty lines inside multiline strings', () => {
    const sources = ['const text = `hello', '', 'world`;', 'const n = 1;'];
    const tokens = highlightDiffLines(sources.map(added), 'example.ts');
    expect(tokens).toHaveLength(4);
    expect(tokens[1]).toEqual([]);
    expect(tokens[2][0].className).toContain('hljs-string');
    expect(tokens[3].find((token) => token.text === 'const')?.className).toContain('hljs-keyword');
    expect(tokens.map((line) => line.map((token) => token.text).join(''))).toEqual(sources);
  });

  it('supports common web, config and scripting file extensions', () => {
    for (const [path, content] of [
      ['Component.tsx', 'export const View = () => <div title="hello" />;'],
      ['config.json', '{"enabled": true}'],
      ['script.py', 'def hello(): return "hello"'],
      ['script.sh', 'echo "hello"'],
      ['page.html', '<script>alert("hello")</script>'],
    ]) {
      const [tokens] = highlightDiffLines([added(content)], path);
      expect(tokens.some((token) => token.className)).toBe(true);
      expect(tokens.map((token) => token.text).join('')).toBe(content);
    }
  });

  it('falls back to plain text for unsupported extensions', () => {
    expect(highlightDiffLines([added('<b>unknown</b>')], 'data.unknown')).toEqual([[]]);
    expect(highlightDiffLines([], 'empty.ts')).toEqual([]);
  });
});
