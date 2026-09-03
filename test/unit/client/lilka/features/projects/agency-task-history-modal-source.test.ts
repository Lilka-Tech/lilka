import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../../../../../../src/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.tsx', import.meta.url),
  'utf8',
);

describe('AgencyTaskHistoryModal deletion', () => {
  it('places a confirmed task deletion action in the modal header', () => {
    expect(source).toContain('aria-label="Excluir task"');
    expect(source).toContain('trpc.taskRouter.deleteTask.useMutation');
    expect(source).toContain('title="Excluir esta task?"');
    expect(source).toContain('confirmLabel="Excluir task"');
    expect(source).toContain('queryTasksByAgency.invalidate({ agencyId })');
  });

  it('places a confirmed task archive action beside deletion', () => {
    expect(source).toContain('Arquivar task');
    expect(source).toContain('Desarquivar task');
    expect(source).toContain('trpc.taskRouter.updateTask.useMutation');
    expect(source).toContain('title="Arquivar esta task?"');
    expect(source).toContain('confirmLabel="Arquivar task"');
    expect(source).toContain('backdropFilter: \'blur(6px)\'');
  });
});
