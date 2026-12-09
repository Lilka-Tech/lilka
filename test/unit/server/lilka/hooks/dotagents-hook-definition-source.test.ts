import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsHookDefinitionSource } from '@/server/lilka/hooks/outbound/sources/dotagents-hook-definition.source';

const USER = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const AGENT = '33333333-3333-4333-8333-333333333333';

const hookYaml = (name: string, options: { id?: string; owner?: string; scope?: string; agent?: string; order?: number } = {}) => `schema: 1
${options.id ? `id: ${options.id}\n` : ''}${options.owner ? `owner_id: ${options.owner}\n` : ''}name: ${name}
event: tool_calling_after
scope: ${options.scope ?? 'project'}
${options.agent ? `agent: ${options.agent}\n` : ''}${options.order !== undefined ? `order: ${options.order}\n` : ''}steps:
  - name: audit
    action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`;

describe('DotAgentsHookDefinitionSource', () => {
  let directory: string;
  let userRoot: string;
  let projectRoot: string;
  let subprojectRoot: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-hook-source-'));
    userRoot = join(directory, 'user');
    projectRoot = join(directory, 'project');
    subprojectRoot = join(directory, 'subproject');
    for (const root of [userRoot, projectRoot, subprojectRoot]) await mkdir(join(root, 'hooks'), { recursive: true });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const createSource = () =>
    new DotAgentsHookDefinitionSource({
      // Same order the memory scope produces: highest precedence first.
      roots: async () => [
        { scope: 'subproject', root: subprojectRoot },
        { scope: 'project', root: projectRoot },
        { scope: 'user', root: userRoot },
      ],
      owners: () => ({ user: USER, project: PROJECT, agent: AGENT }),
      resolveAgent: async (name) => (name === 'Scoped agent' ? AGENT : null),
    });

  it('attributes a definition by its explicit owner id', async () => {
    await writeFile(join(userRoot, 'hooks', 'explicit.yaml'), hookYaml('explicit', { owner: USER, scope: 'user' }));

    const definitions = await createSource().listForOwner('user', USER);

    expect(definitions).toHaveLength(1);
    expect(definitions[0]).toMatchObject({ ownerType: 'user', ownerId: USER, event: 'tool_calling_after' });
    expect(definitions[0].actions[0]).toMatchObject({ config: { kind: 'command', argv: ['true'] } });
  });

  it('attributes by scope when no owner id is written', async () => {
    await writeFile(join(projectRoot, 'hooks', 'project.yaml'), hookYaml('project-hook'));
    await writeFile(join(projectRoot, 'hooks', 'agent.yaml'), hookYaml('agent-hook', { scope: 'agent', agent: 'Scoped agent' }));

    const source = createSource();

    expect((await source.listForOwner('project', PROJECT)).map((item) => item.ownerType)).toEqual(['project']);
    expect((await source.listForOwner('agent', AGENT)).map((item) => item.ownerType)).toEqual(['agent']);
  });

  it('lets the higher scope replace a definition with the same identity', async () => {
    await writeFile(join(userRoot, 'hooks', 'shared.yaml'), hookYaml('shared', { id: 'shared-id', order: 1 }));
    await writeFile(join(subprojectRoot, 'hooks', 'shared.yaml'), hookYaml('shared', { id: 'shared-id', order: 9 }));

    const definitions = await createSource().listForOwner('project', PROJECT);

    expect(definitions).toHaveLength(1);
    expect(definitions[0]).toMatchObject({ order: 9 });
  });

  it('reads the revision from the YAML so file-backed mutations keep concurrency', async () => {
    await writeFile(join(projectRoot, 'hooks', 'versioned.yaml'), `${hookYaml('versioned')}revision: 4\n`);

    const definition = (await createSource().listForOwner('project', PROJECT))[0];

    expect(definition.revision).toBe(4);
  });

  it('exposes the file a definition came from so mutations can target it', async () => {
    const path = join(projectRoot, 'hooks', 'located.yaml');
    await writeFile(path, hookYaml('located'));

    const definition = (await createSource().listForOwner('project', PROJECT))[0];

    expect(definition.sourcePath).toBe(path);
    expect(await readFile(definition.sourcePath!, 'utf8')).toContain('name: located');
  });

  it('derives stable UUID identities accepted by the hook DTO', async () => {
    await writeFile(join(projectRoot, 'hooks', 'anonymous.yaml'), hookYaml('anonymous'));
    const source = createSource();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

    const first = (await source.listForOwner('project', PROJECT))[0];
    const second = (await source.listForOwner('project', PROJECT))[0];

    expect(first.id).toMatch(uuid);
    expect(first.actions[0].id).toMatch(uuid);
    expect(second.id).toBe(first.id);
    expect(second.actions[0].id).toBe(first.actions[0].id);
  });

  it('keeps stable definition and action identities across reads', async () => {
    await writeFile(join(projectRoot, 'hooks', 'stable.yaml'), hookYaml('stable'));

    const source = createSource();
    const first = (await source.listForOwner('project', PROJECT))[0];
    const second = (await source.listForOwner('project', PROJECT))[0];

    expect(second.id).toBe(first.id);
    expect(second.actions.map((action) => action.id)).toEqual(first.actions.map((action) => action.id));
  });

  it('reloads a changed file and honors an explicit invalidation', async () => {
    const path = join(projectRoot, 'hooks', 'reload.yaml');
    await writeFile(path, hookYaml('reload', { order: 1 }));
    const source = createSource();
    expect((await source.listForOwner('project', PROJECT))[0].order).toBe(1);

    await writeFile(path, hookYaml('reload', { order: 2 }));
    const future = new Date(Date.now() + 5_000);
    await utimes(path, future, future);

    expect((await source.listForOwner('project', PROJECT))[0].order).toBe(2);
    await source.invalidate();
    expect((await source.listForOwner('project', PROJECT))[0].order).toBe(2);
  });

  it('ignores package metadata and bundle directories', async () => {
    await mkdir(join(projectRoot, 'hooks', 'packages', 'bundle', '1.0.0'), { recursive: true });
    await writeFile(join(projectRoot, 'hooks', 'bindings.yaml'), 'schema: 1\n');
    await writeFile(join(projectRoot, 'hooks', 'hooks.lock.yaml'), 'schema: 1\npackages: []\n');
    await writeFile(join(projectRoot, 'hooks', 'packages', 'bundle', '1.0.0', 'nested.yaml'), hookYaml('nested'));
    await writeFile(join(projectRoot, 'hooks', 'real.yaml'), hookYaml('real'));

    const definitions = await createSource().listForOwner('project', PROJECT);

    expect(definitions).toHaveLength(1);
  });
});
