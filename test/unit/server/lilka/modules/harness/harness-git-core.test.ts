import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessGitStatusService } from '@/server/lilka/harness/domain/services/harness-git-status.service';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { HARNESS_DOCUMENT_VERSION, HARNESS_MANIFEST_VERSION } from '@/server/shared/schemas/harness-git.schema';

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

  it('reports an embedded harness scoped to the .lilka folder inside a project repository', async () => {
    await exec('git', ['init', '-b', 'main'], { cwd: root });
    await filesystem.initialize(harnessRoot, manifestFor(), emptyWorkspace);
    const status = await new HarnessGitStatusService(filesystem).inspect(harnessRoot, 'project');

    expect(status.repositoryMode).toBe('project');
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
});
