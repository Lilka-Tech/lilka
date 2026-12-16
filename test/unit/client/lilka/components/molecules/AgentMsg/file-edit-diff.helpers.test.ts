import { describe, expect, it } from 'bun:test';
import {
  computeInlineDiffSegments,
  diffLineBlocks,
  extractFileEditDiffPresentation,
  inferLanguageBadge,
  parseUnifiedDiffText,
} from '@/client/lilka/components/molecules/AgentMsg/file-edit-diff.helpers';

describe('file-edit-diff helpers', () => {
  it('infers language badges and tones from file paths', () => {
    expect(inferLanguageBadge('src/server/messages.repository.adapter.ts')).toEqual({ badge: 'TS', tone: 'ts' });
    expect(inferLanguageBadge('src/client/FileEditDiffCard.tsx')).toEqual({ badge: 'TSX', tone: 'ts' });
    expect(inferLanguageBadge('styles/panel.module.css')).toEqual({ badge: 'CSS', tone: 'css' });
    expect(inferLanguageBadge('package.json')).toEqual({ badge: 'JSON', tone: 'json' });
  });

  it('highlights inline token changes between removed and added lines', () => {
    const { removed, added } = computeInlineDiffSegments(
      'return size <= fieldBudget ? field : fallback;',
      'return size <= maxSingleFieldBytes ? field : fallback;',
    );
    expect(removed).toEqual([
      { text: 'return size <= ', emphasis: false },
      { text: 'fieldBudget', emphasis: true },
      { text: ' ? field : fallback;', emphasis: false },
    ]);
    expect(added).toEqual([
      { text: 'return size <= ', emphasis: false },
      { text: 'maxSingleFieldBytes', emphasis: true },
      { text: ' ? field : fallback;', emphasis: false },
    ]);
  });

  it('extracts multi-hunk edit_file payloads with normalized repo path and stats', () => {
    const presentation = extractFileEditDiffPresentation({
      id: 'tc-1',
      name: 'edit_file',
      input: JSON.stringify({
        Path: '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts',
        Edits: [
          {
            Target: 'const largeFields = new Set(FIELDS);\nconst fieldBudget = 512;',
            Replacement: 'const largeFields = new Set(FIELDS);\nconst maxSingleFieldBytes = 32 * 1024;\nconst maxPagePayloadBytes = 512 * 1024;',
          },
          {
            Target: 'return size <= fieldBudget;',
            Replacement: 'return size <= maxSingleFieldBytes;',
          },
        ],
      }),
    });

    expect(presentation).not.toBeNull();
    expect(presentation?.filePath).toBe('src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts');
    expect(presentation?.languageBadge).toBe('TS');
    expect(presentation?.hunks).toHaveLength(2);
    expect(presentation?.additions).toBe(3);
    expect(presentation?.deletions).toBe(2);
    expect(presentation?.hunks[1]?.lines[1]?.segments?.some((segment) => segment.emphasis && segment.text === 'maxSingleFieldBytes')).toBe(true);
  });

  it('parses unified diff patches and ignores non-edit tools', () => {
    const unified = parseUnifiedDiffText(
      ['--- a/src/client/App.tsx', '+++ b/src/client/App.tsx', '@@ -1,3 +1,3 @@', ' const title = "Lilka";', '-const oldVal = 1;', '+const newVal = 2;'].join(
        '\n',
      ),
    );
    expect(unified.filePath).toBe('src/client/App.tsx');
    expect(unified.hunks).toHaveLength(1);
    expect(unified.hunks[0]?.lines.map((line) => line.kind)).toEqual(['context', 'remove', 'add']);

    expect(
      extractFileEditDiffPresentation({
        id: 'tc-read',
        name: 'read_file',
        input: JSON.stringify({ path: 'src/client/App.tsx' }),
      }),
    ).toBeNull();
  });

  it('diffs line blocks cleanly for new files and edits', () => {
    const addedOnly = diffLineBlocks('', 'line 1\nline 2');
    expect(addedOnly.map((line) => line.kind)).toEqual(['add', 'add']);
  });
});
