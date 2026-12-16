import { describe, expect, it } from 'bun:test';
import { APP_MODES, normalizeStoredMode } from '@/client/lilka/contexts/AppModeContext';

describe('AppMode navigation modes', () => {
  it('exposes core navigation modes including settings, usage, console, and projects without duplicates', () => {
    const modes = APP_MODES as readonly string[];
    expect(new Set(modes).size).toBe(modes.length);
    for (const required of ['console', 'usage', 'settings', 'marketplace', 'inbox', 'logs', 'projects']) {
      expect(modes).toContain(required);
    }
  });

  it('does not contain legacy mode names', () => {
    const modes = APP_MODES as readonly string[];
    expect(modes).not.toContain('chat');
    expect(modes).not.toContain('studio');
    expect(modes).not.toContain('vault');
    expect(modes).not.toContain('code');
    expect(modes).not.toContain('browser');
    expect(modes).not.toContain('workshop');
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

  it('migrates removed "workshop"/"agents"/"agencies" to "projects"', () => {
    expect(normalizeStoredMode('workshop')).toBe('projects');
    expect(normalizeStoredMode('agents')).toBe('projects');
    expect(normalizeStoredMode('agencies')).toBe('projects');
  });

  it('keeps valid new modes unchanged', () => {
    expect(normalizeStoredMode('console')).toBe('console');
    expect(normalizeStoredMode('marketplace')).toBe('marketplace');
    expect(normalizeStoredMode('projects')).toBe('projects');
    expect(normalizeStoredMode('logs')).toBe('logs');
    expect(normalizeStoredMode('settings')).toBe('settings');
    expect(normalizeStoredMode('usage')).toBe('usage');
  });

  it('falls back to "projects" for unknown/empty values', () => {
    expect(normalizeStoredMode(null)).toBe('projects');
    expect(normalizeStoredMode('bogus')).toBe('projects');
    expect(normalizeStoredMode('')).toBe('projects');
  });
});
