import { describe, expect, it } from 'bun:test';
import { APP_MODES, normalizeStoredMode } from '@/client/lilka/contexts/AppModeContext';

describe('AppMode navigation modes', () => {
  it('exposes all 11 navigation modes', () => {
    expect(APP_MODES).toEqual(['cowork', 'scout', 'forge', 'console', 'marketplace', 'inbox', 'logs', 'agents', 'agencies', 'projects', 'workshop']);
  });

  it('does not contain legacy mode names', () => {
    const modes = APP_MODES as readonly string[];
    expect(modes).not.toContain('chat');
    expect(modes).not.toContain('studio');
    expect(modes).not.toContain('vault');
    expect(modes).not.toContain('code');
    expect(modes).not.toContain('browser');
  });

  it('migrates legacy "chat", "studio", and "scout" to "projects"', () => {
    expect(normalizeStoredMode('chat')).toBe('projects');
    expect(normalizeStoredMode('studio')).toBe('projects');
    expect(normalizeStoredMode('scout')).toBe('projects');
  });

  it('migrates legacy "vault" and "agent-stack" to "console"', () => {
    expect(normalizeStoredMode('vault')).toBe('console');
    expect(normalizeStoredMode('agent-stack')).toBe('console');
  });

  it('migrates legacy code surfaces to "projects"', () => {
    expect(normalizeStoredMode('code')).toBe('projects');
    expect(normalizeStoredMode('forge')).toBe('projects');
    expect(normalizeStoredMode('cowork')).toBe('projects');
  });

  it('migrates removed "browser" mode to "console"', () => {
    expect(normalizeStoredMode('browser')).toBe('console');
  });

  it('keeps valid new modes unchanged', () => {
    expect(normalizeStoredMode('console')).toBe('console');
    expect(normalizeStoredMode('marketplace')).toBe('marketplace');
    expect(normalizeStoredMode('agents')).toBe('workshop');
    expect(normalizeStoredMode('agencies')).toBe('workshop');
    expect(normalizeStoredMode('projects')).toBe('projects');
    expect(normalizeStoredMode('workshop')).toBe('workshop');
    expect(normalizeStoredMode('logs')).toBe('logs');
  });

  it('falls back to "projects" for unknown/empty values', () => {
    expect(normalizeStoredMode(null)).toBe('projects');
    expect(normalizeStoredMode('bogus')).toBe('projects');
    expect(normalizeStoredMode('')).toBe('projects');
  });
});
