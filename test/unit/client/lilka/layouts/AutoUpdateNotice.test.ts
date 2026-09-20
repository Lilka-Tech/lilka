import { describe, expect, it } from 'bun:test';
import { updateCopy } from '@/client/lilka/layouts/AutoUpdateNotice/AutoUpdateNotice';

describe('AutoUpdateNotice copy', () => {
  it('describes checking, progress, and ready states', () => {
    expect(updateCopy({ status: 'checking' })).toBe('Checking for updates…');
    expect(updateCopy({ status: 'downloading', percent: 42 })).toBe('Downloading update · 42%');
    expect(updateCopy({ status: 'ready', version: '1.2.0' })).toBe('Lilka 1.2.0 ready');
  });
});
