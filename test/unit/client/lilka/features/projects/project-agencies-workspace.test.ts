import { describe, expect, it } from 'bun:test';
import { projectAgenciesPath, projectWorkspacePath, readProjectLastTab, writeProjectLastTab } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { projectWorkspaceHeading, projectWorkspaceTabLabel } from '@/client/lilka/features/projects/projectWorkspacePresentation';

describe('project agencies workspace', () => {
  it('builds agencies tab paths with optional agency query', () => {
    expect(projectWorkspacePath('project-1', 'agencies')).toBe('/projects/project-1/agencies');
    expect(projectAgenciesPath('project-1')).toBe('/projects/project-1/agencies');
    expect(projectAgenciesPath('project-1', 'agency-abc')).toBe('/projects/project-1/agencies?agency=agency-abc');
  });

  it('persists agencies as a valid last tab', () => {
    const store = new Map<string, string>();
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });

    try {
      writeProjectLastTab('project-a', 'agencies');
      expect(readProjectLastTab('project-a')).toBe('agencies');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });

  it('exposes agencies tab labels in presentation helpers', () => {
    expect(projectWorkspaceTabLabel('agencies')).toBe('Agências');
    expect(projectWorkspaceHeading('agencies')).toBe('Agências · Projeto');
  });
});
