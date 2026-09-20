import { expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { type PortableManifest } from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { withPortableRootLock } from '@/server/lilka/harness/portable/portable-root-lock';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const initial = (): PortableManifest => ({
  schemaVersion: 1,
  project: { id: 'portable-project' },
  resources: [],
  aliases: {},
  tombstones: [],
  extensions: {},
  migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
  checkpoint: { reconciledAt: null, revision: 0 },
});

for (const change of ['future-schema', 'valid-external-edit', 'deleted', 'during-atomic-publication']) {
  it(`preserves a manifest changed outside the lock: ${change}`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-manifest-publication-'));
    let publication: (() => Promise<void>) | undefined;
    class InterruptedFilesystem extends PortableFilesystem {
      override async writeTextAtomic(...args: Parameters<PortableFilesystem['writeTextAtomic']>) {
        if (publication) {
          const edit = publication;
          publication = undefined;
          await edit();
        }
        return super.writeTextAtomic(...args);
      }
    }
    try {
      const store = new PortableManifestStore(new InterruptedFilesystem());
      await store.write(root, initial());
      const observed = await store.read(root);
      const next = { ...observed, checkpoint: { reconciledAt: null, revision: 1 } };
      const external = JSON.stringify(
        change === 'valid-external-edit' ? { ...initial(), project: { id: 'portable-project', name: 'External edit' } } : { ...initial(), schemaVersion: 999 },
      );
      if (change === 'deleted') await rm(join(root, 'lilka.json'));
      else if (change === 'during-atomic-publication') publication = () => writeFile(join(root, 'lilka.json'), external);
      else await writeFile(join(root, 'lilka.json'), external);
      await expect(store.write(root, next, { expected: observed })).rejects.toThrow();
      if (change === 'deleted') expect(await readdir(root)).not.toContain('lilka.json');
      else expect(await readFile(join(root, 'lilka.json'), 'utf8')).toBe(external);
      expect((await readdir(root)).filter((path) => path.endsWith('.tmp'))).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

for (const schemaVersion of [1, 999]) {
  it(`refuses stale reconciliation commit after an external v${schemaVersion} edit without advancing its private checkpoint`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-manifest-race-'));
    const privateRoot = await mkdtemp(join(tmpdir(), 'lilka-manifest-race-private-'));
    const previousDataDir = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = privateRoot;
    let arrived!: () => void;
    let proceed!: () => void;
    const entered = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const released = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    let pause = false;
    class PausedManifestStore extends PortableManifestStore {
      override async write(...args: Parameters<PortableManifestStore['write']>) {
        if (pause) {
          arrived();
          await released;
        }
        return super.write(...args);
      }
    }
    try {
      const filesystem = new PortableFilesystem();
      const manifests = new PausedManifestStore(filesystem);
      await manifests.write(root, initial());
      const service = new PortableConfigurationReconciliationService(
        new PortableConfigurationImportService(filesystem),
        new PortableConfigurationProjectionService(new PortableConfigurationStore(filesystem)),
        manifests,
        filesystem,
      );
      pause = true;
      const result = withPortableRootLock(root, () =>
        service.synchronize(
          root,
          'local-project',
          async () => structuredClone(EMPTY_PROJECT_SNAPSHOT),
          async () => undefined,
        ),
      );
      await entered;
      const external = JSON.stringify({ ...initial(), schemaVersion, project: { id: 'portable-project', name: 'External concurrent edit' } });
      await writeFile(join(root, 'lilka.json'), external);
      proceed();
      await expect(result).rejects.toThrow();
      expect(await readFile(join(root, 'lilka.json'), 'utf8')).toBe(external);
      expect(await readdir(privateRoot)).toEqual([]);
    } finally {
      proceed();
      if (previousDataDir === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousDataDir;
      await rm(root, { recursive: true, force: true });
      await rm(privateRoot, { recursive: true, force: true });
    }
  });
}
