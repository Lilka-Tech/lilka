import { describe, expect, it } from 'bun:test';
import { presentSystemOneResult } from '@/server/lilka/messages/domain/services/system-one-result-presentation';

describe('presentSystemOneResult', () => {
  it('returns a single-line string result verbatim (no fence needed)', () => {
    expect(presentSystemOneResult('/Users/dev/lilka')).toBe('/Users/dev/lilka');
  });

  it('preserves multi-line string output by wrapping it in a code fence so Markdown keeps the newlines', () => {
    const gitStatus = 'On branch dev\nChanges not staged for commit:\n\tmodified:   a.ts\n\tmodified:   b.ts';
    const text = presentSystemOneResult(gitStatus);
    expect(text).toBe(['```', gitStatus, '```'].join('\n'));
    // The raw newlines survive inside the fence (Markdown renders it verbatim).
    expect(text).toContain('On branch dev\nChanges not staged');
  });

  it('does not add a trailing blank line inside the fence for output ending in a newline', () => {
    expect(presentSystemOneResult('line1\nline2\n')).toBe('```\nline1\nline2\n```');
  });

  it('uses a longer fence when the content contains backticks', () => {
    const text = presentSystemOneResult('use `code`\nand ```block```');
    expect(text.startsWith('````')).toBe(true);
    expect(text.endsWith('````')).toBe(true);
  });

  it('renders null and undefined as empty text', () => {
    expect(presentSystemOneResult(null)).toBe('');
    expect(presentSystemOneResult(undefined)).toBe('');
  });

  it('stringifies primitive numbers and booleans', () => {
    expect(presentSystemOneResult(42)).toBe('42');
    expect(presentSystemOneResult(true)).toBe('true');
  });

  it('pretty-prints an object into a readable JSON code block (multi-line, non-raw-blob)', () => {
    const result = { currentPath: '/Users/dev/lilka', guides: [{ id: 'g1' }] };
    const text = presentSystemOneResult(result);
    expect(text).toBe(['```json', JSON.stringify(result, null, 2), '```'].join('\n'));
    expect(text).toContain('\n');
    expect(text).not.toBe(JSON.stringify(result));
  });

  it('pretty-prints an array in a JSON code block', () => {
    const result = [{ id: 'g1' }, { id: 'g2' }];
    expect(presentSystemOneResult(result)).toBe(['```json', JSON.stringify(result, null, 2), '```'].join('\n'));
  });
});
