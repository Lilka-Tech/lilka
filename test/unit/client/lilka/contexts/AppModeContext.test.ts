import { describe, expect, it } from 'bun:test';
import { APP_MODES, normalizeStoredMode } from '@/client/lilka/contexts/AppModeContext';

describe('AppMode navigation modes', () => {
  it('exposes all 10 navigation modes', () => {
    expect(APP_MODES).toEqual(['cowork', 'scout', 'forge', 'console', 'marketplace', 'inbox', 'logs', 'agents', 'agencies', 'projects']);
  });

  it('does not contain legacy mode names', () => {
    const modes = APP_MODES as readonly string[];
    expect(modes).not.toContain('chat');
    expect(modes).not.toContain('studio');
    expect(modes).not.toContain('vault');
    expect(modes).not.toContain('code');
    expect(modes).not.toContain('browser');
  });

  it('migrates legacy "chat" and "studio" to "scout"', () => {
    expect(normalizeStoredMode('chat')).toBe('scout');
    expect(normalizeStoredMode('studio')).toBe('scout');
  });

  it('migrates legacy "vault" and "agent-stack" to "console"', () => {
    expect(normalizeStoredMode('vault')).toBe('console');
    expect(normalizeStoredMode('agent-stack')).toBe('console');
  });

  it('migrates legacy "code" to "forge"', () => {
    expect(normalizeStoredMode('code')).toBe('forge');
  });

  it('migrates removed "browser" mode to "console"', () => {
    expect(normalizeStoredMode('browser')).toBe('console');
  });

  it('keeps valid new modes unchanged', () => {
    expect(normalizeStoredMode('scout')).toBe('scout');
    expect(normalizeStoredMode('forge')).toBe('forge');
    expect(normalizeStoredMode('console')).toBe('console');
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
