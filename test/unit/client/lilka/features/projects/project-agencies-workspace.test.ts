import { describe, expect, it } from 'bun:test';
import { projectWorkspaceHeading, projectWorkspaceTabLabel } from '@/client/lilka/features/projects/projectWorkspacePresentation';
import { isImportableProjectAgent } from '@/client/lilka/features/workshop/WorkshopImportDialog';
import { AGENCY_SECTIONS, AGENT_SECTIONS } from '@/client/lilka/features/workshop/workshop.types';
import {
  projectLinesPath,
  projectLineTaskPath,
  projectWorkspacePath,
  readProjectLastTab,
  writeProjectLastTab,
} from '@/client/lilka/lib/projectWorkspaceStorage';

describe('project agencies workspace', () => {
  it('builds agencies tab paths with optional agency query', () => {
    expect(projectWorkspacePath('project-1', 'work')).toBe('/projects/project-1/work');
    expect(projectLinesPath('project-1')).toBe('/projects/project-1/work?view=agencies');
    expect(projectLinesPath('project-1', 'agency-abc')).toBe('/projects/project-1/work?view=agencies&agency=agency-abc');
    expect(projectLineTaskPath('project-1', 'agency-abc', 'task-123')).toBe('/projects/project-1/work?view=agencies&agency=agency-abc&task=task-123');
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
    expect(projectWorkspaceHeading('work')).toBe('Work · Project');
  });

  it('exposes agency details in Workshop so its name can be edited', () => {
    expect(AGENCY_SECTIONS.find((section) => section.id === 'details')?.label).toBe('Details');
    expect(AGENCY_SECTIONS.map((section) => section.id)).toEqual(['overview', 'details', 'flow', 'participants']);
    expect(AGENT_SECTIONS.map((section) => section.id)).toEqual(['overview', 'prompt', 'identity', 'hooks', 'capabilities']);
  });

  it('excludes global ACP_DIRECT, system, and same-project agents from project import list', () => {
    expect(isImportableProjectAgent({ scopeProjectId: null, type: 'acp_direct' }, 'proj-a')).toBe(false);
    expect(isImportableProjectAgent({ scopeProjectId: null, type: 'system' }, 'proj-a')).toBe(false);
    expect(isImportableProjectAgent({ scopeProjectId: 'proj-a', type: 'internal' }, 'proj-a')).toBe(false);
    expect(isImportableProjectAgent({ scopeProjectId: 'proj-b', type: 'internal' }, 'proj-a')).toBe(true);
    expect(isImportableProjectAgent({ scopeProjectId: null, type: 'internal' }, 'proj-a')).toBe(true);
  });
});
