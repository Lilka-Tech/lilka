import { describe, expect, it } from 'bun:test';
import { createCodeEditorTabIconTargets } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/codeEditorTabIconTargets';

describe('createCodeEditorTabIconTargets', () => {
  it('creates one icon resolver target per open tab, not only the active tab', () => {
    const targets = createCodeEditorTabIconTargets(
      [
        { path: '/workspace/src/App.tsx', language: 'typescript' },
        { path: '/workspace/package.json', language: 'json' },
        { path: '/workspace/README.md', language: 'markdown' },
      ],
      '/workspace',
    );

    expect(targets).toEqual([
      {
        key: '/workspace/src/App.tsx',
        name: 'App.tsx',
        isDirectory: false,
        path: 'src/App.tsx',
        languageId: 'typescript',
      },
      {
        key: '/workspace/package.json',
        name: 'package.json',
        isDirectory: false,
        path: 'package.json',
        languageId: 'json',
      },
      {
        key: '/workspace/README.md',
        name: 'README.md',
        isDirectory: false,
        path: 'README.md',
        languageId: 'markdown',
      },
    ]);
  });
});
