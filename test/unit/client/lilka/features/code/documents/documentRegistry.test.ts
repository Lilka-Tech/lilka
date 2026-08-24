import { describe, expect, it } from 'bun:test';
import { buildDocumentDescriptor, listViewerStrategies, registerViewerStrategy, resolveViewerStrategy } from '@/client/lilka/features/code/documents/registry';
import type { DocumentLoadMode, DocumentViewerStrategy } from '@/client/lilka/features/code/documents/types';

const VALID_LOAD_MODES: DocumentLoadMode[] = ['monaco-text', 'text', 'asset-url', 'array-buffer', 'binary-base64', 'none'];

function resolveIdFor(path: string): string {
  return resolveViewerStrategy(buildDocumentDescriptor(path)).id;
}

describe('buildDocumentDescriptor', () => {
  it('extracts name, extension and mime type from an absolute path', () => {
    const descriptor = buildDocumentDescriptor('/workspace/docs/report.pdf', 2048);
    expect(descriptor).toEqual({
      path: '/workspace/docs/report.pdf',
      name: 'report.pdf',
      extension: '.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    });
  });

  it('treats dotfiles and extension-less files as having no extension', () => {
    expect(buildDocumentDescriptor('/workspace/.gitignore').extension).toBe('');
    expect(buildDocumentDescriptor('/workspace/Dockerfile').extension).toBe('');
  });
});

describe('resolveViewerStrategy', () => {
  it('routes each supported file type to its dedicated strategy', () => {
    expect(resolveIdFor('/w/a.pdf')).toBe('pdf');
    expect(resolveIdFor('/w/a.PNG')).toBe('image');
    expect(resolveIdFor('/w/a.svg')).toBe('image');
    expect(resolveIdFor('/w/a.mp4')).toBe('media');
    expect(resolveIdFor('/w/a.mp3')).toBe('media');
    expect(resolveIdFor('/w/a.xlsx')).toBe('spreadsheet');
    expect(resolveIdFor('/w/a.csv')).toBe('spreadsheet');
    expect(resolveIdFor('/w/a.docx')).toBe('word');
    expect(resolveIdFor('/w/a.pptx')).toBe('presentation');
    expect(resolveIdFor('/w/notes.md')).toBe('markdown');
    expect(resolveIdFor('/w/index.html')).toBe('html');
    expect(resolveIdFor('/w/legacy.htm')).toBe('html');
  });

  it('keeps code/text files (and unknown-but-textual) on the Monaco path', () => {
    const code = resolveViewerStrategy(buildDocumentDescriptor('/w/src/index.ts'));
    expect(code.id).toBe('code');
    expect(code.loadMode).toBe('monaco-text');
    expect(resolveIdFor('/w/Dockerfile')).toBe('code');
  });

  it('leaves AI spec markdown under /.specs/ in the code editor', () => {
    expect(resolveIdFor('/w/.specs/plan.md')).toBe('code');
  });

  it('falls back for unknown binary types', () => {
    expect(resolveIdFor('/w/archive.bin')).toBe('fallback');
    expect(resolveIdFor('/w/data.zip')).toBe('fallback');
  });

  it('honours priority: a specialized strategy wins over the code catch-all', () => {
    const strategy = resolveViewerStrategy(buildDocumentDescriptor('/w/photo.png'));
    expect(strategy.priority).toBeGreaterThan(resolveViewerStrategy(buildDocumentDescriptor('/w/x.ts')).priority);
  });

  it('supports registering a new strategy at runtime (extensibility)', () => {
    const customStrategy = {
      id: 'custom-log',
      title: 'Log',
      priority: 200,
      matches: (d) => d.extension === '.mylog',
      loadMode: 'text',
      editable: false,
      icon: 'File',
      component: resolveViewerStrategy(buildDocumentDescriptor('/w/x.bin')).component,
    } satisfies DocumentViewerStrategy;

    registerViewerStrategy(customStrategy);
    expect(resolveIdFor('/w/server.mylog')).toBe('custom-log');
  });
});

describe('strategy contract invariants', () => {
  it('every registered strategy has a unique id and a valid load mode', () => {
    const strategies = listViewerStrategies();
    const ids = strategies.map((strategy) => strategy.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const strategy of strategies) {
      expect(VALID_LOAD_MODES).toContain(strategy.loadMode);
      expect(typeof strategy.matches).toBe('function');
      expect(strategy.component).toBeDefined();
    }
  });

  it('exposes a single lowest-priority fallback that matches everything', () => {
    const strategies = listViewerStrategies();
    const fallback = strategies.find((strategy) => strategy.id === 'fallback');
    expect(fallback).toBeDefined();
    expect(fallback?.matches(buildDocumentDescriptor('/w/anything.zzz'))).toBe(true);
    const minPriority = Math.min(...strategies.map((strategy) => strategy.priority));
    expect(fallback?.priority).toBe(minPriority);
  });

  it('keeps the code strategy on the Monaco load mode', () => {
    const code = listViewerStrategies().find((strategy) => strategy.id === 'code');
    expect(code?.loadMode).toBe('monaco-text');
  });
});
