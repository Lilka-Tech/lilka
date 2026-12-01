import { expect, test } from 'bun:test';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';

function setup(foreign = false) {
  const project: any = { id: 'project', linkedAgencyIds: [] };
  const updates: any[] = [];
  const repo: any = {
    findById: async () => project,
    findAll: async () => (foreign ? [project, { id: 'other', linkedAgencyIds: ['agency'] }] : [project]),
    update: async (_id: string, data: any) => Object.assign(project, data),
  };
  const service = new LinkAgencyToProjectUseCase(
    { debug() {}, warn() {}, error() {} } as any,
    repo,
    { findAgencyById: async () => ({ id: 'agency', projectId: null }) },
    { update: async (...args: any[]) => updates.push(args) } as any,
  );
  return { service, updates, project };
}
test('adopts unclaimed agency into its first project so scoped triggers can select it', async () => {
  const s = setup();
  await s.service.execute({ projectId: 'project', agencyId: 'agency' });
  expect(s.updates).toEqual([['agency', { projectId: 'project' }]]);
  expect(s.project.linkedAgencyIds).toEqual(['agency']);
});
test('does not adopt a legacy agency already linked elsewhere', async () => {
  const s = setup(true);
  await expect(s.service.execute({ projectId: 'project', agencyId: 'agency' })).rejects.toThrow('must be copied');
  expect(s.updates).toEqual([]);
});
