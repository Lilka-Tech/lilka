import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsHookTransformRegistry } from '@/server/lilka/hooks/application/services/dotagents-hook-transform.registry';

const input = (overrides: Record<string, unknown> = {}) => ({
  event: { name: 'user_message_before', projectId: 'project-1', ...(overrides.event as object) },
  config: { threshold: 3 },
  state: { prompt: 'hello' },
});

describe('DotAgentsHookTransformRegistry', () => {
  let directory: string;
  let userRoot: string;
  let projectRoot: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-hook-transforms-'));
    userRoot = join(directory, 'user');
    projectRoot = join(directory, 'project');
    await mkdir(join(userRoot, 'hooks', '_shared'), { recursive: true });
    await mkdir(join(projectRoot, 'hooks', '_shared'), { recursive: true });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const createRegistry = () => {
    const dataSource = {
      getRepository: () => ({ findOneBy: async () => ({ id: 'project-1', localFolderPath: '/workspace' }) }),
    } as never;
    // Same contract as DotAgentsMemoryScopeService: highest precedence (subproject) first.
    const memoryScope = {
      rootsForProject: async () => [
        { scope: 'project' as const, root: projectRoot },
        { scope: 'user' as const, root: userRoot },
      ],
    } as never;
    return new DotAgentsHookTransformRegistry(dataSource, memoryScope);
  };

  it('runs a project transform and normalizes its effects', async () => {
    await writeFile(
      join(projectRoot, 'hooks', '_shared', 'trim-prompt.ts'),
      `export default async function execute(input: { config: Record<string, unknown>; state: Record<string, unknown> }) {
  return {
    effects: [{ type: 'run.metadata.patch', patch: [{ op: 'add', path: '/trimmed', value: input.config.threshold }] }],
    metadata: { cacheDecision: 'dotagents' },
    ignored: true,
  };
}`,
    );
    const registry = createRegistry();

    expect(await registry.execute('trim-prompt', input())).toEqual({
      effects: [{ type: 'run.metadata.patch', patch: [{ op: 'add', path: '/trimmed', value: 3 }] }],
      metadata: { cacheDecision: 'dotagents' },
    });
  });

  it('lets the project scope override the user scope for the same slug', async () => {
    await writeFile(join(userRoot, 'hooks', '_shared', 'pick.ts'), `export default () => ({ metadata: { cacheDecision: 'user' } });`);
    await writeFile(join(projectRoot, 'hooks', '_shared', 'pick.ts'), `export default () => ({ metadata: { cacheDecision: 'project' } });`);

    expect(await createRegistry().execute('pick', input())).toEqual({ metadata: { cacheDecision: 'project' } });
  });

  it('supports index files, the dotagents prefix and execute exports', async () => {
    await mkdir(join(projectRoot, 'hooks', '_shared', 'folder-transform'), { recursive: true });
    await writeFile(join(projectRoot, 'hooks', '_shared', 'folder-transform', 'index.ts'), `export const execute = () => ({ identity: { agentId: 'a' } });`);

    expect(await createRegistry().execute('dotagents:folder-transform', input())).toEqual({ identity: { agentId: 'a' } });
  });

  it('returns undefined for unknown transforms and ignores unsafe slugs', async () => {
    const registry = createRegistry();
    expect(await registry.execute('missing', input())).toBeUndefined();
    expect(await registry.execute('../escape', input())).toBeUndefined();
  });

  it('lists the available slugs across scopes', async () => {
    await writeFile(join(userRoot, 'hooks', '_shared', 'user-only.ts'), `export default () => ({});`);
    await writeFile(join(projectRoot, 'hooks', '_shared', 'project-only.ts'), `export default () => ({});`);

    expect(await createRegistry().list('project-1')).toEqual(['project-only', 'user-only']);
  });
});
