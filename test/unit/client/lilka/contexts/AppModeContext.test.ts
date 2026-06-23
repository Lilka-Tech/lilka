import { describe, expect, it } from 'bun:test';
import { APP_MODES, normalizeStoredMode } from '@/client/lilka/contexts/AppModeContext';

describe('AppMode navigation modes', () => {
  it('exposes all 10 navigation modes', () => {
    expect(APP_MODES).toEqual(['cowork', 'scout', 'forge', 'vault', 'marketplace', 'inbox', 'logs', 'agents', 'agencies', 'projects']);
  });

  it('does not contain legacy mode names', () => {
    const modes = APP_MODES as readonly string[];
    expect(modes).not.toContain('chat');
    expect(modes).not.toContain('studio');
    expect(modes).not.toContain('console');
    expect(modes).not.toContain('code');
  });

  it('migrates legacy "chat" and "studio" to "scout"', () => {
    expect(normalizeStoredMode('chat')).toBe('scout');
    expect(normalizeStoredMode('studio')).toBe('scout');
  });

  it('migrates legacy "console" to "vault"', () => {
    expect(normalizeStoredMode('console')).toBe('vault');
  });

  it('migrates legacy "code" to "forge"', () => {
    expect(normalizeStoredMode('code')).toBe('forge');
  });

  it('keeps valid new modes unchanged', () => {
    expect(normalizeStoredMode('scout')).toBe('scout');
    expect(normalizeStoredMode('forge')).toBe('forge');
    expect(normalizeStoredMode('vault')).toBe('vault');
    expect(normalizeStoredMode('marketplace')).toBe('marketplace');
    expect(normalizeStoredMode('agents')).toBe('agents');
    expect(normalizeStoredMode('agencies')).toBe('agencies');
    expect(normalizeStoredMode('projects')).toBe('projects');
    expect(normalizeStoredMode('cowork')).toBe('cowork');
    expect(normalizeStoredMode('logs')).toBe('logs');
  });

  it('falls back to "scout" for unknown/empty values', () => {
    expect(normalizeStoredMode(null)).toBe('scout');
    expect(normalizeStoredMode('bogus')).toBe('scout');
    expect(normalizeStoredMode('')).toBe('scout');
  });
});
