import { describe, expect, test } from 'bun:test';
import {
  joinWorkspacePath,
  suggestedDuplicatePath,
  workspaceFileName,
  workspaceFileParentPath,
  workspaceRelativePath,
} from '@/client/lilka/features/workspace-files/workspaceFilePath.helpers';

describe('workspaceFilePath helpers', () => {
  test('derives name and parent from absolute paths', () => {
    expect(workspaceFileName('/Users/caleul/project/src/app.ts')).toBe('app.ts');
    expect(workspaceFileParentPath('/Users/caleul/project/src/app.ts')).toBe('/Users/caleul/project/src');
  });

  test('joins paths without duplicate slashes', () => {
    expect(joinWorkspacePath('/Users/caleul/project/', '/src/app.ts')).toBe('/Users/caleul/project/src/app.ts');
  });

  test('suggests duplicate names before file extensions', () => {
    expect(suggestedDuplicatePath('/Users/caleul/project/report.pdf', 1)).toBe('/Users/caleul/project/report copy.pdf');
    expect(suggestedDuplicatePath('/Users/caleul/project/report.pdf', 2)).toBe('/Users/caleul/project/report copy 2.pdf');
  });

  test('returns relative paths inside the workspace root', () => {
    expect(workspaceRelativePath('/Users/caleul/project', '/Users/caleul/project/src/app.ts')).toBe('src/app.ts');
  });
});
