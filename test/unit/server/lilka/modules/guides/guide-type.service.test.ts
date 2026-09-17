import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GuideTypeService } from '@/server/lilka/guides/application/guide-type.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';

async function fixture(options: { transactionError?: Error } = {}) {
  const workspace = await mkdtemp(join(tmpdir(), 'lilka-guide-type-'));
  const root = join(workspace, '.agents');
  await mkdir(join(root, 'guides', 'runbooks'), { recursive: true });
  const originalMetadata = '---\nslug: runbooks\nname: Runbooks\nlilka-schema: 1\n---\n\nOriginal\n';
  await writeFile(join(root, 'guides', 'runbooks', '_type.md'), originalMetadata);
  await writeFile(join(root, 'guides', 'runbooks', 'deploy.md'), '# Deploy\n');

  const current = { id: 'type-1', projectId: 'project-1', slug: 'runbooks', displayName: 'Runbooks', description: 'Original', reserved: false };
  const renamed = { ...current, slug: 'operations', displayName: 'Operations', description: 'Updated' };
  const types = {
    findOne: async ({ where }: any) => {
      if (where.id === current.id) return renamed;
      if (where.slug === 'runbooks') return current;
      return null;
    },
  };
  const updates: unknown[] = [];
  const dataSource = {
    transaction: async (work: (manager: any) => Promise<void>) => {
      if (options.transactionError) throw options.transactionError;
      await work({ update: async (...args: unknown[]) => updates.push(args) });
    },
  };
  const filesystem = new PortableFilesystem();
  const service = new GuideTypeService(
    types as any,
    {} as any,
    { findOne: async () => ({ id: 'project-1', localFolderPath: workspace }) } as any,
    dataSource as any,
    new PortableRootResolver(),
    filesystem,
    new PortableConfigurationStore(filesystem),
  );
  return { workspace, root, originalMetadata, service, updates };
}

it('moves a portable Guide type directory and reconciles its metadata with the database rename', async () => {
  const target = await fixture();
  try {
    const renamed = await target.service.rename({
      projectId: 'project-1',
      slug: 'runbooks',
      nextSlug: 'operations',
      displayName: 'Operations',
      description: 'Updated',
    });

    expect(renamed.slug).toBe('operations');
    expect(await readFile(join(target.root, 'guides', 'operations', 'deploy.md'), 'utf8')).toBe('# Deploy\n');
    expect(await readFile(join(target.root, 'guides', 'operations', '_type.md'), 'utf8')).toContain('slug: operations');
    await expect(readFile(join(target.root, 'guides', 'runbooks', 'deploy.md'), 'utf8')).rejects.toThrow();
    expect(target.updates).toHaveLength(2);
  } finally {
    await rm(target.workspace, { recursive: true, force: true });
  }
});

it('rejects an occupied portable target before changing either database or filesystem', async () => {
  const target = await fixture();
  try {
    await mkdir(join(target.root, 'guides', 'operations'), { recursive: true });
    await writeFile(join(target.root, 'guides', 'operations', 'existing.md'), '# Existing\n');
    await expect(target.service.rename({ projectId: 'project-1', slug: 'runbooks', nextSlug: 'operations', displayName: 'Operations' })).rejects.toThrow(
      'target portable Guide type directory already exists',
    );
    expect(await readFile(join(target.root, 'guides', 'runbooks', 'deploy.md'), 'utf8')).toBe('# Deploy\n');
    expect(await readFile(join(target.root, 'guides', 'operations', 'existing.md'), 'utf8')).toBe('# Existing\n');
    expect(target.updates).toHaveLength(0);
  } finally {
    await rm(target.workspace, { recursive: true, force: true });
  }
});

it('restores the original portable directory and metadata when the database transaction fails', async () => {
  const target = await fixture({ transactionError: new Error('database unavailable') });
  try {
    await expect(
      target.service.rename({
        projectId: 'project-1',
        slug: 'runbooks',
        nextSlug: 'operations',
        displayName: 'Operations',
        description: 'Updated',
      }),
    ).rejects.toThrow('database unavailable');
    expect(await readFile(join(target.root, 'guides', 'runbooks', 'deploy.md'), 'utf8')).toBe('# Deploy\n');
    expect(await readFile(join(target.root, 'guides', 'runbooks', '_type.md'), 'utf8')).toBe(target.originalMetadata);
    await expect(readFile(join(target.root, 'guides', 'operations', 'deploy.md'), 'utf8')).rejects.toThrow();
  } finally {
    await rm(target.workspace, { recursive: true, force: true });
  }
});

it('creates an empty Guide type in the database and portable folder immediately', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'lilka-guide-type-create-'));
  const rows: any[] = [];
  const types = {
    findOne: async ({ where }: any) => rows.find((row) => row.projectId === where.projectId && row.slug === where.slug) ?? null,
    create: (value: any) => ({ id: 'created-type', ...value }),
    save: async (value: any) => {
      rows.push(value);
      return value;
    },
  };
  const filesystem = new PortableFilesystem();
  const root = join(workspace, '.agents');
  await filesystem.writeTextAtomic(root, 'lilka.json', '{"schemaVersion":1}\n');
  const service = new GuideTypeService(
    types as any,
    {} as any,
    { findOne: async () => ({ id: 'project-1', localFolderPath: workspace, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' }) } as any,
    {} as any,
    new PortableRootResolver(),
    filesystem,
    new PortableConfigurationStore(filesystem),
  );
  try {
    const created = await service.create({ projectId: 'project-1', slug: 'Operations', displayName: 'Operations', description: 'Runbooks' });
    expect(created.slug).toBe('operations');
    const metadata = await readFile(join(root, 'guides', 'operations', '_type.md'), 'utf8');
    expect(metadata).toContain('slug: operations');
    expect(metadata).toContain('Runbooks');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it('imports an externally created _type.md into the database listing', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'lilka-guide-type-import-'));
  const rows: any[] = [];
  const types = {
    find: async ({ where }: any) =>
      rows.filter((row) => row.projectId === where.projectId && (where.reserved === undefined || row.reserved === where.reserved)),
    findOne: async ({ where }: any) => rows.find((row) => row.projectId === where.projectId && row.slug === where.slug) ?? null,
    create: (value: any) => ({ id: `type-${rows.length + 1}`, ...value, createdAt: new Date(), updatedAt: new Date() }),
    save: async (value: any) => {
      rows.push(value);
      return value;
    },
    update: async () => undefined,
    remove: async (value: any) => {
      rows.splice(rows.indexOf(value), 1);
    },
  };
  const filesystem = new PortableFilesystem();
  const root = join(workspace, '.agents');
  const store = new PortableConfigurationStore(filesystem);
  await filesystem.writeTextAtomic(root, 'lilka.json', '{"schemaVersion":1}\n');
  await store.writeGuideType(root, { slug: 'decisions', displayName: 'Decisions', description: 'Project decisions' });
  const service = new GuideTypeService(
    types as any,
    { exists: async () => false } as any,
    { findOne: async () => ({ id: 'project-1', localFolderPath: workspace, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' }) } as any,
    {} as any,
    new PortableRootResolver(),
    filesystem,
    store,
  );
  try {
    const listed = await service.list('project-1');
    expect(listed.some((type) => type.slug === 'decisions' && type.displayName === 'Decisions')).toBe(true);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
