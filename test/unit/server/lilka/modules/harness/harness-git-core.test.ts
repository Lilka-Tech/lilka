import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessGitStatusService } from '@/server/lilka/harness/domain/services/harness-git-status.service';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { HARNESS_DOCUMENT_VERSION, HARNESS_MANIFEST_VERSION } from '@/server/shared/schemas/harness-git.schema';
import { HarnessReferenceAliasesSchema } from '@/server/shared/schemas/harness-reference-aliases.schema';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const exec = promisify(execFile);

const manifestFor = (id = 'checkout') => ({
  schemaVersion: HARNESS_MANIFEST_VERSION,
  project: { id, name: 'Checkout' },
  resources: {},
  trust: { executableChanges: 'review-required' as const, externalLinks: 'review-required' as const },
});
const emptyWorkspace = { schemaVersion: HARNESS_DOCUMENT_VERSION, repositories: [] };

describe('Git-native harness core', () => {
  let root: string;
  /** The resolved harness root (embedded `.lilka`), mirroring HarnessLocationResolver output. */
  let harnessRoot: string;
  let security: HarnessSecurityService;
  let parser: HarnessManifestParser;
  let filesystem: HarnessFilesystemStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-harness-'));
    harnessRoot = join(root, '.lilka');
    security = new HarnessSecurityService();
    parser = new HarnessManifestParser(security);
    filesystem = new HarnessFilesystemStore(parser, security);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('replays legacy immutable event identities through declared canonical aliases', async () => {
    const journal = new HarnessEventJournal(filesystem, security);
    const migration = new HarnessMigrationService(filesystem, journal);
    const legacyConversation = 'conversation:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const legacyTrace = 'trace:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, referenceAliases: { [legacyConversation]: 'conversation:main', [legacyTrace]: 'trace:main' } },
      conversations: {
        items: [{ ref: 'conversation:main', title: 'Canonical conversation', kind: 'agent', surface: 'chat', updatedAt: '2026-09-06T00:00:00Z', messages: [] }],
      },
      tasks: {
        items: [],
        comments: [],
        traces: [{ ref: 'trace:main', conversationRef: 'conversation:main', status: 'completed', createdAt: '2026-09-06T00:00:00Z' }],
      },
    });
    await migration.migrateV4(harnessRoot, snapshot);
    const oldPath = await journal.append(harnessRoot, {
      schemaVersion: 1,
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      type: 'trace',
      projectRef: 'project',
      entityRef: legacyTrace,
      occurredAt: '2026-09-07T00:00:00Z',
      checkpoint: 'completed',
      payload: { ref: legacyTrace, conversationRef: legacyConversation, status: 'completed', createdAt: '2026-09-06T00:00:00Z' },
    });
    const oldBytes = await filesystem.readText(harnessRoot, oldPath);
    const current = ProjectSnapshotSchema.parse({ ...snapshot, meta: { ...snapshot.meta, referenceAliases: {} } });
    await migration.migrateV4(harnessRoot, current);
    expect((await filesystem.readManifest(harnessRoot)).referenceAliases?.[legacyTrace]).toBe('trace:main');
    const target = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    const reconciliation = new HarnessReconciliationService(filesystem, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    await (reconciliation as any).projectEvents(harnessRoot, target);
    expect(target.tasks.traces).toHaveLength(1);
    expect(target.tasks.traces[0]?.ref).toBe('trace:main');
    expect(target.tasks.traces[0]?.conversationRef).toBe('conversation:main');
    expect(await filesystem.readText(harnessRoot, oldPath)).toBe(oldBytes);
    const content = [{ type: 'text', ref: legacyTrace, text: legacyConversation }];
    const normalized = (reconciliation as any).canonicalEventReferences(
      { ref: legacyConversation, messages: [{ ref: legacyTrace, content }] },
      { [legacyConversation]: 'conversation:main', [legacyTrace]: 'trace:main' },
    );
    expect(normalized.messages[0].content).toEqual(content);
  });

  it('replays legacy tool-prefixed task checkpoints without duplicating tasks or rewriting journal bytes', async () => {
    const taskId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      traceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        name: 'Legacy checkpoint',
        referenceAliases: { [`task:${taskId}`]: 'task:main', [`trace:${traceId}`]: 'trace:main' },
      },
      tasks: {
        items: [{ ref: 'task:main', type: 'agency', status: 'completed', createdAt: '2026-09-06T00:00:00Z', updatedAt: '2026-09-06T00:00:00Z' }],
        comments: [],
        traces: [],
      },
    });
    const journal = new HarnessEventJournal(filesystem, security);
    await new HarnessMigrationService(filesystem, journal).migrateV4(harnessRoot, snapshot);
    const payload = {
      ...snapshot.tasks.items[0],
      ref: `tool:${taskId}`,
      traceRef: `tool:${traceId}`,
      input: `literal tool:${taskId}`,
      updatedAt: '2026-09-07T00:00:00Z',
    };
    const path = await journal.append(harnessRoot, {
      schemaVersion: 1,
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      type: 'task',
      projectRef: 'project',
      entityRef: `tool:${taskId}`,
      checkpoint: 'completed',
      occurredAt: '2026-09-07T00:00:00Z',
      payload,
    });
    const bytes = await filesystem.readText(harnessRoot, path);
    const target = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    const reconciliation = new HarnessReconciliationService(filesystem, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    await (reconciliation as any).projectEvents(harnessRoot, target);
    expect(target.tasks.items).toHaveLength(1);
    expect(target.tasks.items[0].ref).toBe('task:main');
    expect(target.tasks.items[0].traceRef).toBe('trace:main');
    expect(target.tasks.items[0].input).toBe(`literal tool:${taskId}`);
    expect(await filesystem.readText(harnessRoot, path)).toBe(bytes);
  });

  it('rejects alias chains, cycles, cross-type redirects and non-UUID legacy identities', () => {
    const first = 'trace:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const second = 'trace:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    for (const aliases of [
      { [first]: second, [second]: 'trace:main' },
      { [first]: second, [second]: first },
      { [first]: 'task:main' },
      { 'trace:main': 'trace:other' },
    ]) {
      expect(HarnessReferenceAliasesSchema.safeParse(aliases).success).toBe(false);
    }
  });

  it('links reconciled agents and agencies without dropping existing local resource dependencies', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT) as any;
    snapshot.meta.linkedAgentRefs = ['agent:local'];
    snapshot.meta.linkedAgencyRefs = ['agency:local'];
    snapshot.harness.agents = [{ ref: 'agent:local', modelRef: 'model:local' }];
    snapshot.harness.agencies = [{ ref: 'agency:local' }];
    snapshot.harness.models = [{ ref: 'model:local', providerRef: 'provider:local' }];
    snapshot.harness.providers = [{ ref: 'provider:local' }];
    const documents = [
      { type: 'agent', value: { ref: 'agent:remote', modelRef: 'model:remote' } },
      { type: 'agency', value: { ref: 'agency:remote' } },
      { type: 'model', value: { ref: 'model:remote', providerRef: 'provider:remote' } },
      { type: 'provider', value: { ref: 'provider:remote' } },
    ];
    const reconciliation = new HarnessReconciliationService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    (reconciliation as any).projectDocuments(snapshot, documents);
    expect(snapshot.meta.linkedAgentRefs).toEqual(['agent:local', 'agent:remote']);
    expect(snapshot.meta.linkedAgencyRefs).toEqual(['agency:local', 'agency:remote']);
    for (const name of ['agents', 'agencies', 'models', 'providers']) expect(snapshot.harness[name]).toHaveLength(2);
    (reconciliation as any).projectDocuments(snapshot, documents);
    for (const name of ['agents', 'agencies', 'models', 'providers']) expect(snapshot.harness[name]).toHaveLength(2);
  });

  it('keeps a failed first projection unconfigured and permits a complete retry', async () => {
    const commands = join(harnessRoot, 'resources/commands');
    await mkdir(commands, { recursive: true });
    const migration = new HarnessMigrationService(filesystem, new HarnessEventJournal(filesystem, security));
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, commands: [{ ref: 'command:retry', name: 'Retry', description: 'Recovered projection' }] },
    });
    await chmod(commands, 0o500);
    try {
      await expect(migration.migrateV4(harnessRoot, snapshot)).rejects.toThrow('EACCES');
      expect(await filesystem.isConfigured(harnessRoot)).toBe(false);
      expect((await readdir(commands)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    } finally {
      await chmod(commands, 0o700);
    }
    await migration.migrateV4(harnessRoot, snapshot);
    expect((await filesystem.readManifest(harnessRoot)).resources.command).toHaveLength(1);
    expect(await filesystem.readResource(harnessRoot, 'resources/commands/retry.yaml')).toMatchObject({ description: 'Recovered projection' });
  });

  it('publishes the configured marker only after Git preparation succeeds', async () => {
    const migration = new HarnessMigrationService(filesystem, new HarnessEventJournal(filesystem, security));
    const snapshot = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
    await expect(
      migration.migrateV4(harnessRoot, snapshot, null, {
        beforePublish: async () => {
          expect(await filesystem.isConfigured(harnessRoot)).toBe(false);
          throw new Error('Git preparation failed');
        },
      }),
    ).rejects.toThrow('Git preparation failed');
    expect(await filesystem.isConfigured(harnessRoot)).toBe(false);
    await migration.migrateV4(harnessRoot, snapshot, null, {
      beforePublish: async () => {
        expect(await filesystem.isConfigured(harnessRoot)).toBe(false);
        await exec('git', ['init', '-b', 'main'], { cwd: harnessRoot });
      },
    });
    expect(await filesystem.isConfigured(harnessRoot)).toBe(true);
    expect((await exec('git', ['rev-parse', '--is-inside-work-tree'], { cwd: harnessRoot })).stdout.trim()).toBe('true');
  });

  it('writes deterministic manifests atomically and reads them back', async () => {
    const manifest = {
      schemaVersion: HARNESS_MANIFEST_VERSION,
      project: { id: 'checkout', name: 'Checkout', description: null },
      resources: {},
      trust: { executableChanges: 'review-required' as const, externalLinks: 'review-required' as const },
    };

    await filesystem.initialize(harnessRoot, manifest, emptyWorkspace);

    expect(await filesystem.readManifest(harnessRoot)).toEqual(manifest);
    expect(await filesystem.readWorkspace(harnessRoot)).toEqual(emptyWorkspace);
    expect(await readFile(join(harnessRoot, '.gitignore'), 'utf8')).toContain('.runtime/');
  });

  it('projects a portable snapshot and reopens it from a fresh filesystem boundary without private values or hidden commits', async () => {
    await exec('git', ['init', '-b', 'main'], { cwd: root });
    const journal = new HarnessEventJournal(filesystem, security);
    const migration = new HarnessMigrationService(filesystem, journal);
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'Portable project' },
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        hooks: [
          {
            ref: 'hook:status',
            event: { boundary: 'run', phase: 'before' },
            resolution: 'compose',
            enabled: true,
            order: 0,
            condition: null,
            actions: [
              {
                ref: 'hook:status:action',
                kind: 'transform',
                enabled: true,
                order: 0,
                condition: null,
                reference: { type: 'transform', ref: 'transform:compression' },
                config: { instruction: 'Working' },
                failurePolicy: { kind: 'continue' },
              },
            ],
          },
        ],
        providers: [
          {
            ref: 'provider:portable',
            name: 'Portable provider',
            baseUrl: 'https://models.example.test/v1',
            apiKey: 'secret-value-api-7391',
            authFields: [{ target: 'header' as const, name: 'Authorization', prefix: 'Bearer ', value: 'secret-value-auth-7391' }],
          },
        ],
        commands: [{ ref: 'command:portable', name: 'Portable command', description: 'Runs safely', inputTemplate: '{{input}}' }],
      },
    });

    await migration.migrateV4(harnessRoot, snapshot, 'origin-project');

    const reopenedSecurity = new HarnessSecurityService();
    const reopened = new HarnessFilesystemStore(new HarnessManifestParser(reopenedSecurity), reopenedSecurity);
    const manifest = await reopened.readManifest(harnessRoot);
    const resourceFiles = await reopened.listResourceFiles(harnessRoot);
    const serialized = await Promise.all(resourceFiles.map((file) => reopened.readText(harnessRoot, file))).then((parts) => parts.join('\n'));
    const log = await exec('git', ['log', '--oneline'], { cwd: root }).catch((error: { stderr?: string }) => ({ stdout: '', stderr: error.stderr ?? '' }));

    expect(manifest.project).toMatchObject({ name: 'Portable project', originId: 'origin-project' });
    expect(resourceFiles).toEqual(expect.arrayContaining(['resources/commands/portable-command.yaml', 'resources/providers/portable-provider.yaml']));
    expect(serialized).toContain('https://models.example.test/v1');
    expect(manifest.resources.hook).toHaveLength(1);
    expect(serialized).toContain('hook:status');
    expect(serialized).toContain('Working');
    expect(serialized).toContain('Authorization');
    expect(serialized).toContain('Bearer');
    expect(serialized).not.toMatch(/apiKey|secret-value|PRIVATE_USER_MEMORY/);
    expect(log.stdout).toBe('');
  });

  it('reports the exact effective Harness root before initialization', async () => {
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'project');

    expect(status.state).toBe('unconfigured');
    expect(status.harnessMode).toBe('project');
    expect(status.harnessPath).toBe(harnessRoot);
    expect(status.repositoryPath).toBeNull();
  });

  it('rejects legacy browser session resources after cleanup', () => {
    expect(() =>
      parser.parseManifest(`
schemaVersion: 2
project:
  id: checkout
  name: Checkout
resources:
  browser-session: []
trust:
  executableChanges: review-required
  externalLinks: review-required
`),
    ).toThrow();
  });

  it('rejects credential-shaped content before it reaches Git', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);

    await expect(filesystem.writeResource(harnessRoot, 'resources/agents/unsafe.yaml', { name: 'unsafe', apiKey: 'secret-value' })).rejects.toThrow(
      'Credential-bearing field',
    );
  });

  it('keeps journal entries immutable and idempotent', async () => {
    const journal = new HarnessEventJournal(filesystem, security);
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const event = {
      schemaVersion: HARNESS_DOCUMENT_VERSION,
      id: 'bc7d51f5-73a4-4f09-b707-53ed5c5e097f',
      type: 'task' as const,
      projectRef: 'checkout',
      entityRef: 'task:one',
      occurredAt: '2026-08-29T12:00:00.000Z',
      checkpoint: 'completed' as const,
      payload: { status: 'completed' },
    };

    const path = await journal.append(harnessRoot, event);
    expect(await journal.append(harnessRoot, event)).toBe(path);
    await expect(journal.append(harnessRoot, { ...event, payload: { status: 'failed' } })).rejects.toThrow('Immutable harness entry');
  });

  it('rejects a resource symlink escaping the harness root', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-outside-'));
    try {
      await rm(join(harnessRoot, 'resources', 'skills'), { recursive: true });
      await symlink(outside, join(harnessRoot, 'resources', 'skills'));
      await expect(filesystem.writeResource(harnessRoot, 'resources/skills/escape.yaml', { name: 'escape' })).rejects.toThrow('symlink escapes');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects initialization through an existing resources symlink before creating outside directories', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-init-outside-'));
    try {
      await mkdir(harnessRoot);
      await symlink(outside, join(harnessRoot, 'resources'));
      await expect(filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace)).rejects.toThrow('symlink');
      expect(await readdir(outside)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects a leaf document symlink and a replaced root before reading outside content', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-read-outside-'));
    try {
      await writeFile(join(outside, 'private.yaml'), 'private: OUTSIDE');
      await symlink(join(outside, 'private.yaml'), join(harnessRoot, 'resources', 'skills', 'linked.yaml'));
      await expect(filesystem.readResource(harnessRoot, 'resources/skills/linked.yaml')).rejects.toThrow('symlink');
      await rm(harnessRoot, { recursive: true });
      await symlink(outside, harnessRoot);
      await expect(filesystem.readText(harnessRoot, 'private.yaml')).rejects.toThrow('symbolic link');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects a collection root symlink before listing external files', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-list-outside-'));
    try {
      await writeFile(join(outside, 'private.yaml'), 'private: OUTSIDE');
      await rm(join(harnessRoot, 'resources'), { recursive: true });
      await symlink(outside, join(harnessRoot, 'resources'));
      await expect(filesystem.listResourceFiles(harnessRoot)).rejects.toThrow('symlink');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects linked parents before creating nested resource directories outside the root', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-mkdir-outside-'));
    try {
      await rm(join(harnessRoot, 'resources', 'tools'), { recursive: true });
      await symlink(outside, join(harnessRoot, 'resources', 'tools'));
      await expect(filesystem.writeResource(harnessRoot, 'resources/tools/new/nested.yaml', { name: 'escape' })).rejects.toThrow('symlink');
      expect(await readdir(outside)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects a document swapped to an external symlink after path validation', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-swap-outside-'));
    const target = join(harnessRoot, 'resources', 'skills', 'race.yaml');
    try {
      await writeFile(target, 'name: original');
      await writeFile(join(outside, 'private.yaml'), 'name: OUTSIDE');
      const validate = security.assertNoSymlinkEscape.bind(security);
      security.assertNoSymlinkEscape = async (root, path) => {
        await validate(root, path);
        if (path === target) {
          await rm(target);
          await symlink(join(outside, 'private.yaml'), target);
        }
      };
      await expect(filesystem.readResource(harnessRoot, 'resources/skills/race.yaml')).rejects.toThrow();
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  for (const operation of ['read', 'write', 'remove', 'list'] as const) {
    it(`rejects a parent directory swapped after validation during ${operation}`, async () => {
      await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
      const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-parent-swap-outside-'));
      const collection = join(harnessRoot, 'resources', 'skills');
      const relative = 'resources/skills/race.yaml';
      const target = join(harnessRoot, relative);
      try {
        await writeFile(target, 'name: INSIDE');
        await writeFile(join(outside, 'race.yaml'), 'name: OUTSIDE');
        const validate = security.assertNoSymlinkEscape.bind(security);
        let checks = 0;
        security.assertNoSymlinkEscape = async (root, path) => {
          await validate(root, path);
          if (path !== (operation === 'list' ? collection : target)) return;
          checks++;
          if (checks !== (operation === 'write' ? 2 : 1)) return;
          await rename(collection, collection + '-owned-backup');
          await symlink(outside, collection);
        };
        const action =
          operation === 'read'
            ? filesystem.readResource(harnessRoot, relative)
            : operation === 'write'
              ? filesystem.writeResource(harnessRoot, relative, { name: 'NEW' })
              : operation === 'remove'
                ? filesystem.removeProjectedResource(harnessRoot, relative)
                : filesystem.listResourceFiles(harnessRoot);
        await expect(action).rejects.toThrow();
        expect(await readFile(join(outside, 'race.yaml'), 'utf8')).toBe('name: OUTSIDE');
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });
  }

  it('rejects an ancestor replaced after validation instead of canonicalizing the replacement', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-ancestor-outside-'));
    const saved = root + '-owned-backup';
    let moved = false;
    try {
      await mkdir(join(outside, '.lilka'), { recursive: true });
      await writeFile(join(outside, '.lilka', 'manifest.yaml'), 'name: OUTSIDE');
      const validate = security.assertNoSymlinkEscape.bind(security);
      security.assertNoSymlinkEscape = async (checkedRoot, target) => {
        await validate(checkedRoot, target);
        await rename(root, saved);
        moved = true;
        await symlink(outside, root);
      };
      await expect(filesystem.readText(harnessRoot, 'manifest.yaml')).rejects.toThrow();
      expect(await readFile(join(outside, '.lilka', 'manifest.yaml'), 'utf8')).toBe('name: OUTSIDE');
    } finally {
      if (moved) {
        await rm(root, { force: true });
        await rename(saved, root);
      }
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('publishes concurrent immutable entries without replacing the winning content', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    for (let attempt = 0; attempt < 12; attempt++) {
      const path = `events/tasks/concurrent-${attempt}.json`;
      const results = await Promise.allSettled([
        filesystem.writeJson(harnessRoot, path, { writer: 'first' }, { immutable: true }),
        filesystem.writeJson(harnessRoot, path, { writer: 'second' }, { immutable: true }),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const expected = results[0].status === 'fulfilled' ? 'first' : 'second';
      expect(JSON.parse(await filesystem.readText(harnessRoot, path)).writer).toBe(expected);
    }
    expect((await readdir(join(harnessRoot, 'events', 'tasks'))).some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('reports an embedded harness scoped to the .lilka folder inside a project repository', async () => {
    await exec('git', ['init', '-b', 'main'], { cwd: root });
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'project');

    expect(status.repositoryMode).toBe('project');
    expect(status.harnessPath).toBe(harnessRoot);
    expect(status.state).toBe('dirty');
    // Paths are reported relative to the enclosing project repository.
    expect(status.changedPaths.some((path) => path.includes('manifest.yaml'))).toBe(true);
  });

  it('reports an embedded harness with its own control repository as dedicated', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    await exec('git', ['init', '-b', 'main'], { cwd: harnessRoot });
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'project');

    // An independent .git inside the harness root is treated as its own repository.
    expect(status.repositoryMode).toBe('dedicated');
    expect(status.state).toBe('dirty');
    expect(status.changedPaths).toContain('manifest.yaml');
  });

  it('reports a dedicated external harness repository without committing or pushing', async () => {
    const dedicated = await mkdtemp(join(tmpdir(), 'lilka-harness-dedicated-'));
    try {
      await filesystem.initialize(dedicated, manifestFor(), emptyWorkspace);
      await exec('git', ['init', '-b', 'main'], { cwd: dedicated });
      const status = await new HarnessGitStatusService(filesystem).inspect(dedicated, 'dedicated');

      expect(status.repositoryMode).toBe('dedicated');
      expect(status.repositoryPath).toBe(dedicated);
      expect(status.state).toBe('dirty');
      expect(status.changedPaths).toContain('manifest.yaml');
    } finally {
      await rm(dedicated, { recursive: true, force: true });
    }
  });
  it('distinguishes an unavailable Git repository from incompatible portable content', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'dedicated');
    expect(status.state).toBe('error');
    expect(status.error).toBeTruthy();
    expect(status.changedPaths).toEqual([]);
  });

  it('does not disclose Git status from a root replaced after document validation', async () => {
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    await exec('git', ['init', '-b', 'main'], { cwd: harnessRoot });
    const outside = join(root, 'outside');
    await mkdir(outside);
    await exec('git', ['init', '-b', 'main'], { cwd: outside });
    await writeFile(join(outside, 'outside-sentinel.txt'), 'private');
    const original = filesystem.readWorkspace.bind(filesystem);
    filesystem.readWorkspace = async (path) => {
      const result = await original(path);
      await rename(harnessRoot, join(root, 'captured'));
      await symlink(outside, harnessRoot, 'dir');
      return result;
    };
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'dedicated');
    expect(status.state).toBe('error');
    expect(status.changedPaths).toEqual([]);
    expect(await readFile(join(outside, 'outside-sentinel.txt'), 'utf8')).toBe('private');
  });

  it('rejects a Git worktree configured outside the Harness ancestry', async () => {
    await exec('git', ['init', '-b', 'main'], { cwd: root });
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const outside = join(root, 'outside');
    await mkdir(outside);
    await writeFile(join(outside, 'outside-sentinel.txt'), 'private');
    await exec('git', ['config', 'core.worktree', outside], { cwd: root });
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'project');
    expect(status.state).toBe('incompatible');
    expect(status.changedPaths).toEqual([]);
  });
});
