import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../../../../../../src/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.tsx', import.meta.url),
  'utf8',
);

describe('AgencyTaskHistoryModal deletion', () => {
  it('places a confirmed task deletion action in the modal header', () => {
    expect(source).toContain("uiText('projects.delete.task.cffdf6')");
    expect(source).toContain('trpc.taskRouter.deleteTask.useMutation');
    expect(source).toContain("uiText('projects.delete.this.task.53b02a')");
    expect(source).toContain("uiText('projects.delete.task.cffdf6')");
    expect(source).toContain('queryTasksByAgency.invalidate({ agencyId })');
  });
});
