import { describe, expect, it } from 'bun:test';
import { detectEditorLanguage } from '@/client/lilka/features/code/utils/detectEditorLanguage';

describe('detectEditorLanguage', () => {
  it('maps common extensions to Monaco language ids', () => {
    expect(detectEditorLanguage('src/index.ts')).toBe('typescript');
    expect(detectEditorLanguage('src/App.tsx')).toBe('typescript');
    expect(detectEditorLanguage('src/main.js')).toBe('javascript');
    expect(detectEditorLanguage('src/Widget.jsx')).toBe('javascript');
    expect(detectEditorLanguage('test.c')).toBe('c');
    expect(detectEditorLanguage('README.md')).toBe('markdown');
  });

  it('maps tsx and jsx to Monaco-supported ids so they get highlighted', () => {
    // Monaco nao possui os ids "typescriptreact"/"javascriptreact"; usar
    // esses ids deixaria o arquivo sem cores (cai para plaintext).
    expect(detectEditorLanguage('component.tsx')).toBe('typescript');
    expect(detectEditorLanguage('component.jsx')).toBe('javascript');
  });

  it('supports a broad variety of languages', () => {
    expect(detectEditorLanguage('main.py')).toBe('python');
    expect(detectEditorLanguage('lib.rs')).toBe('rust');
    expect(detectEditorLanguage('app.go')).toBe('go');
    expect(detectEditorLanguage('Main.java')).toBe('java');
    expect(detectEditorLanguage('script.rb')).toBe('ruby');
    expect(detectEditorLanguage('style.scss')).toBe('scss');
    expect(detectEditorLanguage('query.sql')).toBe('sql');
    expect(detectEditorLanguage('schema.graphql')).toBe('graphql');
    expect(detectEditorLanguage('main.tf')).toBe('hcl');
    expect(detectEditorLanguage('deploy.ps1')).toBe('powershell');
    expect(detectEditorLanguage('config.toml')).toBe('ini');
    expect(detectEditorLanguage('App.kt')).toBe('kotlin');
    expect(detectEditorLanguage('run.sh')).toBe('shell');
  });

  it('recognizes well-known extensionless files', () => {
    expect(detectEditorLanguage('Dockerfile')).toBe('dockerfile');
  });

  it('falls back to plaintext for unknown extensions', () => {
    expect(detectEditorLanguage('Makefile')).toBe('plaintext');
    expect(detectEditorLanguage('no-extension')).toBe('plaintext');
  });
});
