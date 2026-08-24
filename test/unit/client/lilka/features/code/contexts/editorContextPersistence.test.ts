import { describe, expect, it } from 'bun:test';
import { parseStoredEditorState } from '@/client/lilka/features/code/contexts/EditorContext';

const openFiles = [
  { type: 'file' as const, path: '/project/first.ts', language: 'typescript', isDirty: true },
  { type: 'file' as const, path: '/project/second.ts', language: 'typescript', isDirty: false },
];

describe('EditorContext persistence', () => {
  it('restores the active file when it still belongs to the open tabs', () => {
    const state = parseStoredEditorState(JSON.stringify({ openFiles, activeFilePath: '/project/second.ts' }));

    expect(state.activeFilePath).toBe('/project/second.ts');
    expect(state.openFiles).toHaveLength(2);
    expect(state.openFiles.every((file) => !file.isDirty && !file.changedOnDisk)).toBe(true);
  });

  it('falls back to an open file when the stored active path is missing or stale', () => {
    expect(parseStoredEditorState(JSON.stringify({ openFiles, activeFilePath: null })).activeFilePath).toBe('/project/first.ts');
    expect(parseStoredEditorState(JSON.stringify({ openFiles, activeFilePath: '/project/missing.ts' })).activeFilePath).toBe('/project/first.ts');
  });

  it('does not invent an active file when no tabs can be restored', () => {
    expect(parseStoredEditorState(null)).toEqual({ openFiles: [], activeFilePath: null });
    expect(parseStoredEditorState('{invalid')).toEqual({ openFiles: [], activeFilePath: null });
  });
});
