import { describe, expect, it } from 'bun:test';
import { updateCopy } from '@/client/lilka/layouts/AutoUpdateNotice/AutoUpdateNotice';

describe('AutoUpdateNotice copy', () => {
  it('describes checking, progress, and ready states', () => {
    expect(updateCopy({ status: 'checking' })).toBe('Buscando atualização…');
    expect(updateCopy({ status: 'downloading', percent: 42 })).toBe('Baixando atualização · 42%');
    expect(updateCopy({ status: 'ready', version: '1.2.0' })).toBe('Lilka 1.2.0 pronto');
  });
});
