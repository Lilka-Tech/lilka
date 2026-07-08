import { describe, expect, it } from 'bun:test';
import { basenameOf, extensionOf, guessMimeType } from '@/client/lilka/features/code/documents/mime';

describe('basenameOf', () => {
  it('returns the final path segment', () => {
    expect(basenameOf('/a/b/c.txt')).toBe('c.txt');
    expect(basenameOf('/a/b/')).toBe('b');
    expect(basenameOf('solo.md')).toBe('solo.md');
  });
});

describe('extensionOf', () => {
  it('returns the lowercased extension including the dot', () => {
    expect(extensionOf('/a/report.PDF')).toBe('.pdf');
    expect(extensionOf('archive.tar.gz')).toBe('.gz');
  });

  it('returns empty string for dotfiles and extension-less files', () => {
    expect(extensionOf('/a/.gitignore')).toBe('');
    expect(extensionOf('/a/Dockerfile')).toBe('');
  });
});

describe('guessMimeType', () => {
  it('maps common extensions to mime types', () => {
    expect(guessMimeType('/a/b.pdf')).toBe('application/pdf');
    expect(guessMimeType('.png')).toBe('image/png');
    expect(guessMimeType('/a/clip.mp4')).toBe('video/mp4');
    expect(guessMimeType('/a/sheet.xlsx')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(guessMimeType('/a/notes.md')).toBe('text/markdown');
  });

  it('falls back to octet-stream for unknown extensions', () => {
    expect(guessMimeType('/a/thing.unknownext')).toBe('application/octet-stream');
    expect(guessMimeType('/a/Dockerfile')).toBe('application/octet-stream');
  });
});
