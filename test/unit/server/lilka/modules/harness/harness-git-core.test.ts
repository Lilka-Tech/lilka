import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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

describe('Git-native harness core', () => {
  let root: string;
  let security: HarnessSecurityService;
  let parser: HarnessManifestParser;
  let filesystem: HarnessFilesystemStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-harness-'));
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
    const workspace = { schemaVersion: HARNESS_DOCUMENT_VERSION, repositories: [] };

    await filesystem.initialize(root, manifest, workspace);

    expect(await filesystem.readManifest(root)).toEqual(manifest);
    expect(await filesystem.readWorkspace(root)).toEqual(workspace);
    expect(await readFile(join(root, '.lilka', '.gitignore'), 'utf8')).toContain('.runtime/');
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
    await filesystem.initialize(
      root,
      {
        schemaVersion: HARNESS_MANIFEST_VERSION,
        project: { id: 'checkout', name: 'Checkout' },
        resources: {},
        trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
      },
      { schemaVersion: HARNESS_DOCUMENT_VERSION, repositories: [] },
    );

    await expect(filesystem.writeResource(root, 'resources/agents/unsafe.yaml', { name: 'unsafe', apiKey: 'secret-value' })).rejects.toThrow(
      'Credential-bearing field',
    );
  });

  it('keeps journal entries immutable and idempotent', async () => {
    const journal = new HarnessEventJournal(filesystem, security);
    await filesystem.initialize(
      root,
      {
        schemaVersion: HARNESS_MANIFEST_VERSION,
        project: { id: 'checkout', name: 'Checkout' },
        resources: {},
        trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
      },
      { schemaVersion: HARNESS_DOCUMENT_VERSION, repositories: [] },
    );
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

    const path = await journal.append(root, event);
    expect(await journal.append(root, event)).toBe(path);
    await expect(journal.append(root, { ...event, payload: { status: 'failed' } })).rejects.toThrow('Immutable harness entry');
  });

  it('rejects a resource symlink escaping the project root', async () => {
    await filesystem.initialize(
      root,
      {
        schemaVersion: HARNESS_MANIFEST_VERSION,
        project: { id: 'checkout', name: 'Checkout' },
        resources: {},
        trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
      },
      { schemaVersion: HARNESS_DOCUMENT_VERSION, repositories: [] },
    );
    const outside = await mkdtemp(join(tmpdir(), 'lilka-harness-outside-'));
    try {
      await rm(join(root, '.lilka', 'resources', 'skills'), { recursive: true });
      await symlink(outside, join(root, '.lilka', 'resources', 'skills'));
      await expect(filesystem.writeResource(root, 'resources/skills/escape.yaml', { name: 'escape' })).rejects.toThrow('symlink escapes');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('reports a dedicated harness repository without committing or pushing', async () => {
    await filesystem.initialize(
      root,
      {
        schemaVersion: HARNESS_MANIFEST_VERSION,
        project: { id: 'checkout', name: 'Checkout' },
        resources: {},
        trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
      },
      { schemaVersion: HARNESS_DOCUMENT_VERSION, repositories: [] },
    );
    await exec('git', ['init', '-b', 'main'], { cwd: join(root, '.lilka') });
    const status = await new HarnessGitStatusService(filesystem).inspect(root);

    expect(status.repositoryMode).toBe('dedicated');
    expect(status.state).toBe('dirty');
    expect(status.changedPaths).toContain('manifest.yaml');
  });
});
