import { describe, expect, it } from 'bun:test';
import {
  detectKnowledgeMime,
  isKnowledgeMimeCompatible,
  sanitizeKnowledgeFilename,
} from '@/server/lilka/knowledge-labs/inbound/controllers/knowledge-upload.controller';

describe('Knowledge managed upload validation', () => {
  it('removes traversal and unsafe characters from filenames', () => {
    expect(sanitizeKnowledgeFilename('../../ relatório final?.pdf')).toBe('relat_rio_final_.pdf');
  });

  it('uses magic bytes instead of trusting a disguised extension', () => {
    expect(detectKnowledgeMime(Buffer.from('%PDF-1.7'), '.txt')).toBe('application/pdf');
    expect(isKnowledgeMimeCompatible('application/pdf', '.txt')).toBeFalse();
    expect(isKnowledgeMimeCompatible('application/pdf', '.pdf')).toBeTrue();
    expect(detectKnowledgeMime(Buffer.from([0, 1, 2, 3]), '.pdf')).toBeNull();
  });

  it('recognizes legacy XLS compound documents but rejects other compound binaries', () => {
    const compound = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(detectKnowledgeMime(compound, '.xls')).toBe('application/vnd.ms-excel');
    expect(detectKnowledgeMime(compound, '.exe')).toBeNull();
  });
});
