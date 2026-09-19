import { describe, expect, it, mock } from 'bun:test';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { HarnessRouter } from '@/server/lilka/harness/inbound/routers/harness.router';
import { ReconcileHarnessInputSchema } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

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
  it('exposes a read-only preview and activates a legacy migration through the application service', async () => {
    const project = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Legacy', harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true };
    let migrationState: 'required' | 'migrated' = 'required';
    const location = {
      resolvePortable: async () => ({
        root: '/workspace/.agents',
        legacyRoot: '/workspace/.lilka',
        mode: 'workspace',
        migrationState,
        project,
      }),
    };
    const preview = {
      mode: 'workspace',
      sourceRoot: '/workspace/.lilka',
      destinationRoot: '/workspace/.agents',
      mappings: [],
      files: 3,
      bytes: 120,
      conflicts: [],
      unsafe: [],
      ignoredInstructions: [],
      canMigrate: true,
    } as const;
    const migration = {
      previewLegacy: mock(async () => preview),
      execute: mock(async () => ({ backupPath: '/workspace/.lilka.backup', files: 3, bytes: 120 })),
    };
    const manifests = {
      write: mock(async (_root: string, value: { migration: { incomplete: boolean } }) => {
        if (!value.migration.incomplete) migrationState = 'migrated';
      }),
      read: mock(async () => ({ schemaVersion: 1, resources: [] })),
    };
    const configuration = { project: mock(async () => undefined) };
    const history = { projectProject: mock(async () => ({ conversations: 1, tasks: 1, records: 2 })) };
    const projects = { update: mock(async (_id: string, fields: object) => Object.assign(project, fields)), findById: async () => project };
    const service = new ProjectHarnessService(
      {} as never,
      { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) } as never,
      {} as never,
      location as never,
      {} as never,
      {} as never,
      { inspect: async () => ({ ...cleanStatus, state: 'valid' }) } as never,
      {} as never,
      projects as never,
      {} as never,
      history as never,
      configuration as never,
      manifests as never,
      migration as never,
    );
    (service as any).ensureGitOwnership = async () => undefined;

    expect(await service.previewPortableMigration(project.id)).toEqual(preview);
    const result = await service.executePortableMigration(project.id);
    expect(result).toMatchObject({ projectId: project.id, events: 2 });
    expect(migration.execute).toHaveBeenCalledTimes(1);
    expect(manifests.write).toHaveBeenCalledTimes(2);
    expect(projects.update).toHaveBeenCalledWith(project.id, { harnessAdoptionStatus: 'initializing', harnessSharingEnabled: false });
    expect(projects.update).toHaveBeenCalledWith(project.id, { harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true });
  });

  it('initializes a new project directly in the portable root without writing the legacy Harness', async () => {
    const project = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Portable', harnessAdoptionStatus: 'absent', harnessSharingEnabled: false };
    let migrated = false;
    const projects = { findById: async () => project, update: async (_id: string, fields: object) => Object.assign(project, fields) };
    const location = {
      resolvePortable: async () => ({
        root: '/workspace/.agents',
        mode: 'workspace',
        migrationState: migrated ? 'migrated' : 'not-required',
        project,
      }),
    };
    const legacyMigration = { migrateV4: mock(async () => ({})) };
    const manifests = {
      write: mock(async () => {
        migrated = true;
      }),
      read: mock(async () => ({ schemaVersion: 1, resources: [] })),
    };
    const configuration = { project: mock(async () => undefined) };
    const history = { projectProject: mock(async () => ({ conversations: 0, tasks: 0, records: 0 })) };
    const service = new ProjectHarnessService(
      {} as never,
      { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) } as never,
      {} as never,
      location as never,
      legacyMigration as never,
      {} as never,
      { inspect: async () => ({ state: 'clean', repositoryMode: 'project', repositoryPath: '/workspace', changedPaths: [], error: null }) } as never,
      {} as never,
      projects as never,
      {} as never,
      history as never,
      configuration as never,
      manifests as never,
    );
    (service as any).ensureGitOwnership = async () => undefined;
    const result = await service.initialize(project.id);
    expect(result).toMatchObject({ projectId: project.id, projectRef: project.id, events: 0 });
    expect(manifests.write).toHaveBeenCalledTimes(1);
    expect(configuration.project).toHaveBeenCalledTimes(1);
    expect(history.projectProject).toHaveBeenCalledTimes(1);
    expect(legacyMigration.migrateV4).toHaveBeenCalledTimes(0);
  });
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

for (const portable of [false, true]) {
  it(`forwards explicit cognitive bindings through reconcile API and ${portable ? 'portable' : 'Git Harness'} application (CRU-08/25)`, async () => {
    const f = serviceFixture({ sharingEnabled: true });
    const service = f.service as any;
    const id = '00000000-0000-4000-8000-000000000001';
    const local = '00000000-0000-4000-8000-000000000002';
    const input = ReconcileHarnessInputSchema.parse({
      projectId: id,
      decisionBindings: { [`decision-model:${id}`]: local },
      acpBindings: { [`acp-provider:${id}`]: local },
    });
    let applied: unknown;
    if (portable) {
      service.location.resolvePortable = async () => ({ migrationState: 'migrated', root: '/workspace/.agents' });
      service.snapshots = { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) };
      service.portableConfigurationReconciliation = {
        reconcile: async (_root: string, snapshot: unknown) => ({ changedSnapshot: true, snapshot, conflicts: [], manifest: {} }),
      };
      service.portableManifests = { read: async () => ({}), write: async () => undefined };
      service.portableHistoryImport = { importProject: async () => ({ conversations: 0, tasks: 0, records: 0 }) };
      service.applySnapshot = {
        execute: async (_project: string, _snapshot: unknown, options: unknown) => {
          applied = options;
        },
      };
    } else {
      service.reconciliation.apply = async (_project: string, _root: string, acpBindings: unknown, decisionBindings: unknown) => {
        applied = { acpBindings, decisionBindings };
        return cleanStatus.reconciliation;
      };
    }
    await HarnessRouter.prototype.reconcile.call({ harness: f.service } as any, input);
    expect(applied).toMatchObject({ acpBindings: input.acpBindings, decisionBindings: input.decisionBindings });
  });
}

it('exposes missing cognitive bindings for portable status without applying imported files (CRU-08/25)', async () => {
  const f = serviceFixture({ sharingEnabled: true });
  const service = f.service as any;
  const id = '00000000-0000-4000-8000-000000000001';
  const requirement = { ref: `decision-model:${id}`, name: 'Closed decision', backendKind: 'fake', externalModelId: 'fixture' };
  service.location.resolvePortable = async () => ({ migrationState: 'migrated', root: '/workspace/.agents', project: f.project, mode: 'workspace' });
  service.snapshots = { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) };
  service.portableConfigurationReconciliation = {
    previewSnapshot: async () => [],
    inspectDecisionRequirements: async () => [requirement],
    reconcile: () => {
      throw new Error('Status cannot apply portable documents');
    },
  };
  service.applySnapshot = {
    describeDecisionBindings: async () => [{ ...requirement, localId: null }],
    execute: () => {
      throw new Error('Status cannot write resources');
    },
  };
  const result = await service.status(id);
  expect(result.reconciliation.decisionBindings).toEqual([{ ...requirement, localId: null }]);
});
