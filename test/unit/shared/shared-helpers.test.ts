import { describe, expect, it } from 'bun:test';
import { mergeHookContexts, parseHookCommandOutput } from '@/server/shared/helpers/hook-command-output.helper';
import { classify, type FileTypeCategory } from '@/shared/helpers/file-type-classifier.helper';
import { appendNarrativeText } from '@/shared/helpers/narrative-text.helper';
import { formatProtectedToolPayload, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';

describe('FileTypeClassifier', () => {
  it('classifies markdown, image, video, office, code, unknown, extensionless, and dotfile names', () => {
    expect(classify('README.md')).toBe('markdown');
    expect(classify('notes.markdown')).toBe('markdown');
    expect(classify('logo.png')).toBe('image');
    expect(classify('photo.JPG')).toBe('image');
    expect(classify('icon.svg')).toBe('image');
    expect(classify('demo.mp4')).toBe('video');
    expect(classify('clip.MOV')).toBe('video');
    expect(classify('report.docx')).toBe('office');
    expect(classify('sheet.xlsx')).toBe('office');
    expect(classify('manual.pdf')).toBe('office');
    expect(classify('index.ts')).toBe('code');
    expect(classify('main.py')).toBe('code');
    expect(classify('config.yaml')).toBe('code');
    expect(classify('archive.zip')).toBe('other');
    expect(classify('data.bin')).toBe('other');
    expect(classify('LICENSE')).toBe('other');
    expect(classify('Makefile')).toBe('other');
    expect(classify('.env')).toBe('other');
    expect(classify('.gitignore')).toBe('other');

    const known: FileTypeCategory[] = ['markdown', 'image', 'video', 'office', 'code', 'other'];
    for (const name of ['a.md', 'b.png', 'c.mp4', 'd.pdf', 'e.ts', 'f.unknown', 'g', '.hidden']) {
      expect(known).toContain(classify(name));
    }
  });
});

describe('hook-command-output.helper', () => {
  it('parses JSON additionalContext payloads, falls back to plain stdout, and merges chunks', () => {
    expect(parseHookCommandOutput(JSON.stringify({ additionalContext: 'Project rules' }))).toBe('Project rules');
    expect(parseHookCommandOutput('AGENTS.md contents')).toBe('AGENTS.md contents');
    expect(mergeHookContexts(['alpha', '', 'beta'])).toBe('alpha\n\n---\n\nbeta');
  });
});

describe('appendNarrativeText', () => {
  it('concatenates streaming deltas, extends ACP upserts, and replaces unrelated upserts', () => {
    expect(appendNarrativeText('visualização', ' são `summary`')).toBe('visualização são `summary`');
    expect(appendNarrativeText('modo `summary` exibe', ' apenas texto.')).toBe('modo `summary` exibe apenas texto.');
    expect(appendNarrativeText('Os dois modos', 'Os dois modos de visualização')).toBe('Os dois modos de visualização');
    expect(appendNarrativeText('abc', 'xyz')).toBe('xyz');
  });
});

describe('presentation redaction', () => {
  it('redacts nested credentials and serialized payloads without changing the source or token counts', () => {
    const source = {
      inputTokens: 120,
      toolCallId: 'call-1',
      env: { OPENAI_API_KEY: 'environment-secret', DB_PASSWORD: 'database-secret' },
      input: { apiKey: 'short-secret', client_secret: 'another-secret' },
      echo: 'echoed short-secret',
      output: JSON.stringify({ authorization: 'Basic encoded-secret', rows: [{ password: 'with spaces' }] }),
    };
    const copy = structuredClone(source);
    const protectedValue = redactPresentationValue(source);
    const serialized = JSON.stringify(protectedValue);
    for (const secret of ['environment-secret', 'database-secret', 'short-secret', 'another-secret', 'encoded-secret', 'with spaces'])
      expect(serialized).not.toContain(secret);
    expect(protectedValue).toMatchObject({ inputTokens: 120, toolCallId: 'call-1' });
    expect(source).toEqual(copy);
  });

  it('protects plain text, incomplete streamed JSON, bearer credentials and signed URLs', () => {
    for (const text of [
      '{"password":"short-secret',
      'apiKey=short-secret',
      'OPENAI_API_KEY=short-secret',
      'Authorization: Basic short-secret',
      'https://example.test/file?access_token=short-secret',
      'https://name:short-secret@example.test',
      'Bearer short-secret',
    ])
      expect(redactPresentationText(text)).not.toContain('short-secret');
    const output = formatProtectedToolPayload('{"apiKey":"sk-QA_SYNTHETIC_SECRET_1234567890","ok":true}');
    expect(output).toContain('[REDACTED]');
    expect(output).toContain('"ok": true');
  });
});
