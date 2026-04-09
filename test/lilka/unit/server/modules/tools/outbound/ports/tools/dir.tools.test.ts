import { describe, expect, it } from 'bun:test';
import { DirTools } from '@/server/modules/lilka/tools/outbound/seed/tools/file-system-tools/dir.tools';

describe('DirTools', () => {
  it('has dir_create tool', () => {
    expect(DirTools.dir_create).toBeDefined();
    expect(DirTools.dir_create.name).toBe('dir_create');
  });

  it('has correct parameter schema for dir_create', () => {
    const schema = DirTools.dir_create.parametersSchema;
    expect(schema.required).toContain('path');
  });
});
