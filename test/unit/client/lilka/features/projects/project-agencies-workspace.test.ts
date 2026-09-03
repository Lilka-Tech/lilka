import { describe, expect, it } from 'bun:test';
import { projectWorkspaceHeading, projectWorkspaceTabLabel } from '@/client/lilka/features/projects/projectWorkspacePresentation';
import {
  projectAgenciesPath,
  projectAgencyTaskPath,
  projectWorkspacePath,
  readProjectLastTab,
  writeProjectLastTab,
} from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { AGENCY_SECTIONS } from '@/client/lilka/features/workshop/workshop.types';

describe('project agencies workspace', () => {
  it('builds agencies tab paths with optional agency query', () => {
    expect(projectWorkspacePath('project-1', 'work')).toBe('/projects/project-1/work');
    expect(projectAgenciesPath('project-1')).toBe('/projects/project-1/work?view=agencies');
    expect(projectAgenciesPath('project-1', 'agency-abc')).toBe('/projects/project-1/work?view=agencies&agency=agency-abc');
    expect(projectAgencyTaskPath('project-1', 'agency-abc', 'task-123')).toBe('/projects/project-1/work?view=agencies&agency=agency-abc&task=task-123');
  });

  it('migrates legacy broker tab storage to work', () => {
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
      writeProjectLastTab('project-a', 'work');
      expect(readProjectLastTab('project-a')).toBe('work');
      store.set('lilka:project:project-a:lastTab', 'broker');
      expect(readProjectLastTab('project-a')).toBe('work');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });

  it('exposes work tab labels in presentation helpers', () => {
    expect(projectWorkspaceTabLabel('work')).toBe('Work');
    expect(projectWorkspaceHeading('work')).toBe('Work · Projeto');
  });

  it('exposes agency details in Workshop so its name can be edited', () => {
    expect(AGENCY_SECTIONS.find((section) => section.id === 'details')?.label).toBe('Detalhes');
  });
});
