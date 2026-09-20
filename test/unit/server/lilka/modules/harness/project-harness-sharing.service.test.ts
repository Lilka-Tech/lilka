import { describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { HarnessRouter } from '@/server/lilka/harness/inbound/routers/harness.router';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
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
  const location = { resolve: mock(async () => ({ harnessRoot: '/workspace/.agents', mode: 'project', project })) };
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
  harnessPath: '/workspace/.agents',
  repositoryPath: '/workspace',
  changedPaths: [],
  error: null,
  provenanceMismatch: false,
  reconciliation: { created: [], updated: [], archived: [], conflicts: [], pendingReview: [], rejected: [] },
};

describe('ProjectHarnessService sharing consent', () => {
  it('rejects legacy `.lilka` migration in v0', async () => {
    const project = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Legacy', harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true };
    const location = {
      resolvePortable: async () => ({
        root: '/workspace/.agents',
        legacyRoot: null,
        mode: 'workspace',
        migrationState: 'not-required' as const,
        project,
      }),
    };
    const service = new ProjectHarnessService(
      {} as never,
      { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) } as never,
      {} as never,
      location as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.previewPortableMigration(project.id)).rejects.toThrow('v0');
    await expect(service.executePortableMigration(project.id)).rejects.toThrow('v0');
  });

  it('initializes a new project directly in the portable root without writing the legacy Harness', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-sharing-initialize-'));
    const project = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Portable', harnessAdoptionStatus: 'absent', harnessSharingEnabled: false };
    let migrated = false;
    const projects = { findById: async () => project, update: async (_id: string, fields: object) => Object.assign(project, fields) };
    const location = {
      resolvePortable: async () => ({
        root,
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
    const result = await service.initialize(project.id).finally(() => rm(root, { recursive: true, force: true }));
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

    expect(result).toMatchObject({ enabled: false, preservedHarnessPath: '/workspace/.agents' });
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
      { resolve: async () => ({ project, harnessRoot: '/owned/.agents', mode: 'project' }) } as never,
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
    const root = await mkdtemp(join(tmpdir(), 'lilka-sharing-binding-'));
    if (portable) {
      service.location.resolvePortable = async () => ({ migrationState: 'migrated', root });
      service.snapshots = { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) };
      service.portableConfigurationReconciliation = {
        synchronize: async (_root: string, _project: string, build: () => Promise<unknown>, apply: (snapshot: unknown) => Promise<void>) => {
          await apply(await build());
          return { conflicts: [] };
        },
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
    try {
      await HarnessRouter.prototype.reconcile.call({ harness: f.service } as any, input);
      expect(applied).toMatchObject({ acpBindings: input.acpBindings, decisionBindings: input.decisionBindings });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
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

it('returns incompatible portable status for unsafe files, schema and unsupported dependencies without publishing changes', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'lilka-portable-status-'));
  const root = join(workspace, '.agents');
  const f = serviceFixture({ sharingEnabled: true });
  const service = f.service as any;
  const filesystem = new PortableFilesystem();
  const manifests = new PortableManifestStore(filesystem);
  const imports = new PortableConfigurationImportService(filesystem);
  const location = { migrationState: 'migrated', root, project: f.project, mode: 'workspace' };
  service.location.resolvePortable = async () => location;
  service.snapshots = { execute: async () => structuredClone(EMPTY_PROJECT_SNAPSHOT) };
  service.portableManifests = manifests;
  service.portableSyncState = new PortableSyncStateService({ resolveForProject: async () => location } as never, manifests, imports);
  service.portableConfigurationReconciliation = {
    previewSnapshot: async () => [],
    inspectDecisionRequirements: async () => {
      await imports.inspect(root);
      return [];
    },
  };
  try {
    await manifests.write(root, {
      schemaVersion: 1,
      project: { id: 'portable-project' },
      resources: [],
      aliases: {},
      tombstones: [],
      extensions: {},
      migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
      checkpoint: { reconciledAt: null, revision: 0 },
    });
    const manifestBefore = await readFile(join(root, 'lilka.json'), 'utf8');
    service.portableSyncState.recordProjectionFailure('project-1', root, new Error('Portable conversation metadata conflict: conversation-1'));
    const historyConflict = await service.status('project-1');
    expect(historyConflict.state).toBe('incompatible');
    expect(historyConflict.portable.sync.error).toBe('Portable conversation metadata conflict: conversation-1');
    expect(historyConflict.portable.sync.conflicts).toBe(1);
    service.portableSyncState.clearProjectionFailure('project-1');
    expect((await service.status('project-1')).portable.sync.error).toBeNull();
    await writeFile(join(workspace, 'private.txt'), 'PRIVATE_STATUS_SENTINEL');
    await mkdir(join(root, 'guides/security'), { recursive: true });
    await symlink(join(workspace, 'private.txt'), join(root, 'guides/security/outside.md'));
    const unsafe = await service.status('project-1');
    expect(unsafe.state).toBe('incompatible');
    expect(unsafe.portable.sync.error).toContain('Symlink escapes portable root');
    expect(JSON.stringify(unsafe)).not.toContain('PRIVATE_STATUS_SENTINEL');
    expect(await readFile(join(root, 'lilka.json'), 'utf8')).toBe(manifestBefore);
    await rm(join(root, 'guides/security/outside.md'));
    await writeFile(join(root, 'lilka.json'), manifestBefore.replace('"schemaVersion": 1', '"schemaVersion": 999'));
    const invalid = await service.status('project-1');
    expect(invalid.state).toBe('incompatible');
    expect(invalid.portable.sync.error).toContain('schemaVersion');
    expect(await readFile(join(root, 'lilka.json'), 'utf8')).toContain('999');
    await writeFile(join(root, 'lilka.json'), manifestBefore);
    service.snapshots.execute = async () => {
      throw new BadRequestException('Automatic .agents sharing cannot preserve advisor dependency');
    };
    const dependency = await service.status('project-1');
    expect(dependency.state).toBe('incompatible');
    expect(dependency.portable.sync.error).toContain('cannot preserve advisor');
    expect(await readFile(join(root, 'lilka.json'), 'utf8')).toBe(manifestBefore);
    service.snapshots.execute = async () => {
      throw new TypeError('unexpected implementation failure');
    };
    await expect(service.status('project-1')).rejects.toThrow('unexpected implementation failure');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
