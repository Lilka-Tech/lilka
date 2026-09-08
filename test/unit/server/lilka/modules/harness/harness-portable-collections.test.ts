import { expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-collections-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
  const security = new HarnessSecurityService();
  const fs = new HarnessFilesystemStore(new HarnessManifestParser(security), security);
  const migration = new HarnessMigrationService(fs, new HarnessEventJournal(fs, security));
  const reconcile = new HarnessReconciliationService(fs, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { root, fs, migration, reconcile, snapshot: ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT) };
}

it('writes and reopens project memory scope settings without treating them as memory entries', async () => {
  const f = await fixture();
  try {
    f.snapshot.memories.scopeSetting = { enabled: false, maxContextEntries: 7, config: { mode: 'manual' } };
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = await f.fs.listResourceFiles(f.root);
    const docs = await Promise.all(
      files.map(async (path) => ({ type: path.split('/')[1] === 'memories' ? 'memory' : 'workspace', value: await f.fs.readResource(f.root, path) })),
    );
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.memories.scopeSetting).toEqual(f.snapshot.memories.scopeSetting);
    expect(reopened.memories.entries).toEqual([]);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('writes and reopens task comments as journal events, preserving execution scope and evidence', async () => {
  const f = await fixture();
  try {
    f.snapshot.tasks.comments = [
      {
        ref: 'task-comment:qa',
        taskRef: 'task:qa',
        authorType: 'user',
        body: 'QA portable feedback',
        evidence: [{ kind: 'file', ref: 'file:qa' }],
        createdAt: '2026-09-05T00:00:00.000Z',
        executionScope: { agencyRef: null, stepVisitId: 'visit-qa', invocationPath: [] },
      },
    ];
    await f.migration.migrateV4(f.root, f.snapshot);
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    await (f.reconcile as any).projectEvents(f.root, reopened);
    expect(reopened.tasks.comments).toEqual(f.snapshot.tasks.comments);
    await f.migration.migrateV4(f.root, f.snapshot);
    expect(await f.fs.listEventFiles(f.root)).toHaveLength(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('writes and reopens workspace metadata from a Git directory without inventing local checkout paths', async () => {
  const f = await fixture();
  try {
    f.snapshot.workspaces.bundles = [{ ref: 'bundle:qa', status: 'ready', schemaVersion: 1, trust: 'untrusted', reviewStatus: 'pending' }];
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = await f.fs.listResourceFiles(f.root);
    const docs = await Promise.all(
      files
        .filter((path) => path.startsWith('resources/workspaces/'))
        .map(async (path) => ({ type: 'workspace', value: await f.fs.readResource(f.root, path) })),
    );
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.workspaces).toEqual(f.snapshot.workspaces);
    expect(JSON.stringify(docs)).not.toContain(f.root);
    expect(() => execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: f.root, stdio: 'ignore' })).toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('projects ACP requirements as inert metadata and reopens their stable references', async () => {
  const f = await fixture();
  try {
    f.snapshot.harness.acpProviders = [{ ref: 'acp-provider:00000000-0000-4000-8000-000000000081', name: 'Portable ACP' }];
    await f.migration.migrateV4(f.root, f.snapshot);
    const files = (await f.fs.listResourceFiles(f.root)).filter((path) => path.startsWith('resources/acp-providers/'));
    expect(files).toHaveLength(1);
    const docs = await Promise.all(files.map(async (path) => ({ type: 'acp-provider', value: await f.fs.readResource(f.root, path) })));
    const reopened = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    (f.reconcile as any).projectDocuments(reopened, docs);
    expect(reopened.harness.acpProviders).toEqual(f.snapshot.harness.acpProviders);
    expect(Object.keys(docs[0]!.value as object).sort()).toEqual(['name', 'ref']);
    expect((await f.fs.readManifest(f.root)).resources['acp-provider']).toHaveLength(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
