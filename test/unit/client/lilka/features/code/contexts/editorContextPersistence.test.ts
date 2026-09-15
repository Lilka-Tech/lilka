import { describe, expect, it } from 'bun:test';
import { getEditorStateStorageKey, parseStoredEditorState } from '@/client/lilka/features/code/contexts/EditorContext';

const openFiles = [
  { type: 'file' as const, path: '/project/first.ts', language: 'typescript', isDirty: true },
  { type: 'file' as const, path: '/project/second.ts', language: 'typescript', isDirty: false },
];

describe('EditorContext persistence', () => {
  it('isolates persisted tabs by project while keeping the global editor separate', () => {
    expect(getEditorStateStorageKey()).toBe('lilka:code:editor');
    expect(getEditorStateStorageKey('project-a')).toBe('lilka:code:editor:project:project-a');
    expect(getEditorStateStorageKey('project-b')).toBe('lilka:code:editor:project:project-b');
    expect(getEditorStateStorageKey('project-a')).not.toBe(getEditorStateStorageKey('project-b'));
  });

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
    expect(parseStoredEditorState(null)).toEqual({ openFiles: [], activeFilePath: null, openTerminals: [] });
    expect(parseStoredEditorState('{invalid')).toEqual({ openFiles: [], activeFilePath: null, openTerminals: [] });
  });

  it('re-derives language from the path so stale/invalid ids never survive', () => {
    // Uma tab .tsx pode ter sido persistida com o id invalido "typescriptreact"
    // (que o Monaco nao reconhece). Ao carregar, deve virar "typescript".
    const state = parseStoredEditorState(
      JSON.stringify({
        openFiles: [{ type: 'file', path: '/project/main.tsx', language: 'typescriptreact', isDirty: false }],
        activeFilePath: '/project/main.tsx',
      }),
    );

    expect(state.openFiles).toHaveLength(1);
    expect(state.openFiles[0]?.language).toBe('typescript');
  });

  it('restores persisted terminal tabs for the same project surface', () => {
    const state = parseStoredEditorState(
      JSON.stringify({
        openFiles,
        activeFilePath: '/project/first.ts',
        openTerminals: [{ id: 'term-1', sessionId: 'session-1', label: 'Terminal 1' }],
      }),
    );

    expect(state.openTerminals).toEqual([{ id: 'term-1', sessionId: 'session-1', label: 'Terminal 1' }]);
  });
});
