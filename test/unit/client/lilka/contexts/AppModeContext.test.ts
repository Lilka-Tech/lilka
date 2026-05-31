import { describe, expect, it } from 'bun:test';
import { APP_MODES, normalizeStoredMode } from '@/client/lilka/contexts/AppModeContext';

describe('AppMode (Studio rename)', () => {
  it('exposes "studio" and no longer "chat"', () => {
    expect(APP_MODES).toContain('studio');
    expect(APP_MODES as readonly string[]).not.toContain('chat');
  });

  it('migrates a persisted legacy "chat" mode to "studio"', () => {
    expect(normalizeStoredMode('chat')).toBe('studio');
  });

  it('keeps valid modes and falls back to console for unknown/empty', () => {
    expect(normalizeStoredMode('code')).toBe('code');
    expect(normalizeStoredMode('studio')).toBe('studio');
    expect(normalizeStoredMode(null)).toBe('console');
    expect(normalizeStoredMode('bogus')).toBe('console');
  });
});
