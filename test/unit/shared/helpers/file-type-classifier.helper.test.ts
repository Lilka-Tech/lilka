import { describe, expect, it } from 'bun:test';
import { classify, type FileTypeCategory } from '@/shared/helpers/file-type-classifier.helper';

describe('FileTypeClassifier', () => {
  // VIEW-01 / VIEW-12: `.md` classifies as markdown (spec: "só Markdown" preset shows exactly .md).
  it('classifies markdown files as markdown', () => {
    expect(classify('README.md')).toBe('markdown');
    expect(classify('notes.markdown')).toBe('markdown');
  });

  // VIEW-01: each selectable type maps by explicit extension rule.
  it('classifies image files as image', () => {
    expect(classify('logo.png')).toBe('image');
    expect(classify('photo.JPG')).toBe('image');
    expect(classify('icon.svg')).toBe('image');
  });

  it('classifies video files as video', () => {
    expect(classify('demo.mp4')).toBe('video');
    expect(classify('clip.MOV')).toBe('video');
  });

  it('classifies office documents as office', () => {
    expect(classify('report.docx')).toBe('office');
    expect(classify('sheet.xlsx')).toBe('office');
    expect(classify('manual.pdf')).toBe('office');
  });

  it('classifies source code files as code', () => {
    expect(classify('index.ts')).toBe('code');
    expect(classify('main.py')).toBe('code');
    expect(classify('config.yaml')).toBe('code');
  });

  // VIEW-12: unknown extension and no-extension names never fail; they fall back to `other`.
  it('classifies unknown extensions as other', () => {
    expect(classify('archive.zip')).toBe('other');
    expect(classify('data.bin')).toBe('other');
  });

  it('classifies files without an extension as other (VIEW-12)', () => {
    expect(classify('LICENSE')).toBe('other');
    expect(classify('Makefile')).toBe('other');
  });

  // VIEW-12: dotfiles have no extension (a leading dot is not an extension) → other.
  it('treats dotfiles as other, not by their trailing segment', () => {
    expect(classify('.env')).toBe('other');
    expect(classify('.gitignore')).toBe('other');
  });

  it('never returns a value outside the known categories', () => {
    const known: FileTypeCategory[] = ['markdown', 'image', 'video', 'office', 'code', 'other'];
    for (const name of ['a.md', 'b.png', 'c.mp4', 'd.pdf', 'e.ts', 'f.unknown', 'g', '.hidden']) {
      expect(known).toContain(classify(name));
    }
  });
});
