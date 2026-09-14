import { describe, expect, it, mock } from 'bun:test';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';

function serviceFixture(options?: { configured?: boolean; sharingEnabled?: boolean; originId?: string }) {
  const project = { id: 'project-1', harnessSharingEnabled: options?.sharingEnabled ?? false };
  const projects = {
    findById: mock(async () => project),
    update: mock(async (_id: string, fields: Record<string, unknown>) => Object.assign(project, fields)),
  };
  const filesystem = {
    isConfigured: mock(async () => options?.configured ?? true),
    readManifest: mock(async () => ({ schemaVersion: 2, resources: {}, project: { id: 'portable-project', originId: options?.originId } })),
  };
  const location = { resolve: mock(async () => ({ harnessRoot: '/workspace/.lilka', mode: 'project', project })) };
  const service = new ProjectHarnessService(
    {} as never,
    {} as never,
    filesystem as never,
    location as never,
    {} as never,
    {} as never,
    { inspect: async () => cleanStatus } as never,
    { reviewOrigin: async () => ({ trusted: false }), inspect: async () => cleanStatus.reconciliation, apply: async () => cleanStatus.reconciliation } as never,
    projects as never,
  );
  return { service, project, projects, filesystem };
}

const cleanStatus = {
  state: 'valid',
  configured: true,
  repositoryMode: 'project',
  harnessMode: 'project',
  harnessPath: '/workspace/.lilka',
  repositoryPath: '/workspace',
  changedPaths: [],
  error: null,
  provenanceMismatch: false,
  reconciliation: { created: [], updated: [], archived: [], conflicts: [], pendingReview: [], rejected: [] },
};

describe('ProjectHarnessService sharing consent', () => {
  it('reports the manifest version and declared resource counts for review', async () => {
    const { service, filesystem } = serviceFixture({ configured: true });
    filesystem.readManifest.mockImplementation(async () => ({
      schemaVersion: 2,
      project: { id: 'portable-project', originId: undefined },
      resources: {
        command: [
          { id: 'a', path: 'resources/commands/a.yaml' },
          { id: 'b', path: 'resources/commands/b.yaml' },
        ],
      },
    }));
    expect(await service.status('project-1')).toMatchObject({ manifestVersion: 2, resourceCounts: { command: 2 } });
  });

  it('disables projection without deleting the configured Harness', async () => {
    const { service, project, projects, filesystem } = serviceFixture({ configured: true, sharingEnabled: true });
    service.status = mock(async () => cleanStatus) as never;

    const result = await service.setSharing({ projectId: project.id, enabled: false });

    expect(result).toMatchObject({ enabled: false, preservedHarnessPath: '/workspace/.lilka' });
    expect(projects.update).toHaveBeenCalledWith(project.id, { harnessSharingEnabled: false, harnessAdoptionStatus: 'declined' });
    expect(filesystem.isConfigured).toHaveBeenCalledTimes(1);
  });

  it('auto-adopts an existing configured Harness when sharing is still off', async () => {
    const { service, project, projects } = serviceFixture({ configured: true });
    service.status = mock(async () => cleanStatus) as never;
    service.setSharing = mock(async () => ({ enabled: true, preservedHarnessPath: null, status: cleanStatus })) as never;

    const result = await service.ensureSharingFromDisk(project.id);

    expect(result).toMatchObject({ adopted: true, enabled: true });
    expect(service.setSharing).toHaveBeenCalledWith({ projectId: project.id, enabled: true });
    expect(projects.update).not.toHaveBeenCalled();
  });

  it('skips auto-adoption when sharing was explicitly declined', async () => {
    const { service, project } = serviceFixture({ configured: true });
    project.harnessAdoptionStatus = 'declined';
    service.status = mock(async () => cleanStatus) as never;
    service.setSharing = mock(async () => ({ enabled: true, preservedHarnessPath: null, status: cleanStatus })) as never;

    const result = await service.ensureSharingFromDisk(project.id);

    expect(result).toMatchObject({ adopted: false, enabled: false });
    expect(service.setSharing).not.toHaveBeenCalled();
  });

  it('reactivates a valid existing Harness after explicit consent', async () => {
    const { service, project, projects } = serviceFixture({ configured: true });
    service.status = mock(async () => cleanStatus) as never;

    const result = await service.setSharing({ projectId: project.id, enabled: true });

    expect(result.enabled).toBe(true);
    expect(projects.update).toHaveBeenCalledWith(project.id, { harnessSharingEnabled: true, harnessAdoptionStatus: 'pending_review' });
    expect(projects.update).toHaveBeenCalledWith(project.id, { harnessAdoptionStatus: 'adopted' });
  });

  it('keeps conflicted existing content in review instead of projecting it', async () => {
    const { service, project, projects } = serviceFixture({ configured: true });
    service.status = mock(async () => ({
      ...cleanStatus,
      reconciliation: { ...cleanStatus.reconciliation, conflicts: [{ path: 'manifest.yaml', message: 'conflict' }] },
    })) as never;

    await service.setSharing({ projectId: project.id, enabled: true });

    expect(projects.update).toHaveBeenCalledWith(project.id, { harnessSharingEnabled: true, harnessAdoptionStatus: 'pending_review' });
  });

  it('rejects journal and reconciliation writes while sharing is disabled', async () => {
    const { service } = serviceFixture({ sharingEnabled: false });
    await expect(service.reconcile('project-1')).rejects.toThrow('Ative explicitamente');
    await expect(service.append('project-1', {} as never)).rejects.toThrow('Ative explicitamente');
  });

  it('uses sharing consent for all resources regardless of origin without another approval', async () => {
    const { service, projects } = serviceFixture({ sharingEnabled: true, originId: 'another-project' });

    expect(await service.reconcile('project-1')).toEqual(cleanStatus.reconciliation);
    expect(projects.update).toHaveBeenCalledWith('project-1', { harnessAdoptionStatus: 'adopted' });
  });
  it('persists initialization intent before filesystem writes and restores disabled state on failure', async () => {
    const project = { id: 'pending', harnessAdoptionStatus: 'absent', harnessSharingEnabled: false };
    const projects = { findById: async () => project, update: async (_id: string, fields: object) => Object.assign(project, fields) };
    let service: ProjectHarnessService;
    const migration = {
      migrateV4: async () => {
        expect(project.harnessAdoptionStatus).toBe('initializing');
        expect(project.harnessSharingEnabled).toBe(false);
        await expect(service.initialize(project.id)).rejects.toThrow('andamento');
        await expect(service.setSharing({ projectId: project.id, enabled: false })).rejects.toThrow('andamento');
        await expect(service.setHarnessRepository({ projectId: project.id, repositoryPath: '/other' })).rejects.toThrow('localização');
        throw new Error('owned write failure');
      },
    };
    service = new ProjectHarnessService(
      {} as never,
      { execute: async () => ({}) } as never,
      { isConfigured: async () => false, recoverInterruptedWrites: async () => undefined } as never,
      { resolve: async () => ({ project, harnessRoot: '/owned/.lilka', mode: 'project' }) } as never,
      migration as never,
      {} as never,
      {} as never,
      {} as never,
      projects as never,
    );
    await expect(service.initialize(project.id)).rejects.toThrow('owned write failure');
    expect(project).toEqual({ id: 'pending', harnessAdoptionStatus: 'absent', harnessSharingEnabled: false });
  });
});
