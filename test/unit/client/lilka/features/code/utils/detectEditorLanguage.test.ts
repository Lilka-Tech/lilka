import { describe, expect, it } from 'bun:test';
import { detectEditorLanguage } from '@/client/lilka/features/code/utils/detectEditorLanguage';

describe('detectEditorLanguage', () => {
  it('maps common extensions to Monaco language ids', () => {
    expect(detectEditorLanguage('src/index.ts')).toBe('typescript');
    expect(detectEditorLanguage('src/App.tsx')).toBe('typescriptreact');
    expect(detectEditorLanguage('test.c')).toBe('c');
    expect(detectEditorLanguage('README.md')).toBe('markdown');
  });

  it('falls back to plaintext for unknown extensions', () => {
    expect(detectEditorLanguage('Makefile')).toBe('plaintext');
    expect(detectEditorLanguage('no-extension')).toBe('plaintext');
  });
});
