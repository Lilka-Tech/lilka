import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GuideService } from '@/server/lilka/guides/application/guide.service';

const temporaryDirectories: string[] = [];
afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))));

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-guides-workspace-'));
  const outside = await mkdtemp(join(tmpdir(), 'lilka-guides-outside-'));
  temporaryDirectories.push(root, outside);
  const repository = {
    create: (value: unknown) => value,
    save: async (value: unknown) => value,
    findOne: async () => null,
  };
  const revisions = { ...repository, find: async () => [] };
  const projects = { findOne: async () => ({ id: 'project', localFolderPath: root }) };
  return {
    root,
    outside,
    service: new GuideService(repository as never, revisions as never, repository as never, projects as never, repository as never),
  };
}

const workspaceGuide = (sourcePath: string) => ({
  projectId: 'project',
  name: 'Runbook',
  description: '',
  kind: 'runbook' as const,
  sourceType: 'workspace-file' as const,
  sourcePath,
  managedContent: null,
  loading: 'on-demand' as const,
  matchers: {},
  isPublic: true,
  isActive: true,
});

describe('GuideService workspace boundaries', () => {
  it('accepts a file whose real path remains inside the workspace', async () => {
    const { root, service } = await fixture();
    await writeFile(join(root, 'runbook.md'), '# Safe');
    await expect(service.create(workspaceGuide('runbook.md'))).resolves.toMatchObject({ sourcePath: 'runbook.md' });
  });

  it('rejects path traversal and symlink escapes', async () => {
    const { root, outside, service } = await fixture();
    await writeFile(join(outside, 'secret.md'), 'outside');
    await symlink(join(outside, 'secret.md'), join(root, 'linked.md'));
    await expect(service.create(workspaceGuide('../secret.md'))).rejects.toThrow();
    await expect(service.create(workspaceGuide('linked.md'))).rejects.toThrow('Guide file escapes the project workspace');
  });

  it('rejects required-on-match guides without a deterministic matcher', async () => {
    const { service } = await fixture();
    await expect(
      service.create({
        ...workspaceGuide('unused.md'),
        sourceType: 'managed',
        sourcePath: null,
        managedContent: '# Managed',
        loading: 'required-on-match',
        matchers: { intents: [], paths: [], tools: [] },
      }),
    ).rejects.toThrow('need at least one intent');
  });

  it('rejects required path matchers that escape the workspace namespace', async () => {
    const { service } = await fixture();
    await expect(
      service.create({
        ...workspaceGuide('unused.md'),
        sourceType: 'managed',
        sourcePath: null,
        managedContent: '# Managed',
        loading: 'required-on-match',
        matchers: { intents: [], paths: ['../outside/**'], tools: [] },
      }),
    ).rejects.toThrow('must stay relative');
  });
});
