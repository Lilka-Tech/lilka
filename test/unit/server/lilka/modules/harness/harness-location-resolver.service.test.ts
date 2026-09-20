import { describe, expect, it, mock } from 'bun:test';
import { join, resolve } from 'node:path';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';

const makeProjects = (project: unknown) =>
  ({
    findById: mock(async () => project),
  }) as never;

describe('HarnessLocationResolver', () => {
  it('resolves the embedded .agents root when no dedicated repository is set', () => {
    const resolver = new HarnessLocationResolver(makeProjects(null));
    const location = resolver.resolveForProject({ localFolderPath: '/workspace/app', harnessRepositoryPath: null });
    expect(location.mode).toBe('project');
    expect(location.harnessRoot).toBe(join(resolve('/workspace/app'), '.agents'));
  });

  it('resolves the dedicated repository as the harness root', () => {
    const resolver = new HarnessLocationResolver(makeProjects(null));
    const location = resolver.resolveForProject({ localFolderPath: '/workspace/app', harnessRepositoryPath: '/shared/harness-repo' });
    expect(location.mode).toBe('dedicated');
    expect(location.harnessRoot).toBe(resolve('/shared/harness-repo'));
  });

  it('prefers the dedicated repository even when a local folder is present', () => {
    const resolver = new HarnessLocationResolver(makeProjects(null));
    const location = resolver.resolveForProject({ localFolderPath: '/workspace/app', harnessRepositoryPath: '/shared/harness-repo' });
    expect(location.mode).toBe('dedicated');
    expect(location.harnessRoot).not.toContain('.agents');
  });

  it('throws when neither a workspace nor a dedicated repository is configured', () => {
    const resolver = new HarnessLocationResolver(makeProjects(null));
    expect(() => resolver.resolveForProject({ localFolderPath: null, harnessRepositoryPath: null })).toThrow('no configured local workspace');
  });

  it('resolves by project id and returns the project', async () => {
    const project = { id: 'p1', localFolderPath: '/workspace/app', harnessRepositoryPath: null };
    const resolver = new HarnessLocationResolver(makeProjects(project));
    const location = await resolver.resolve('p1');
    expect(location.mode).toBe('project');
    expect(location.project).toBe(project as never);
  });

  it('throws NotFound when resolving an unknown project id', async () => {
    const resolver = new HarnessLocationResolver(makeProjects(null));
    await expect(resolver.resolve('missing')).rejects.toThrow('Project not found');
  });
});
