import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';

const projectId = '00000000-0000-4000-8000-000000000001';

describe('DotAgentsToolFilesService', () => {
  let sandbox: string;
  let previousHome: string | undefined;
  let service: DotAgentsToolFilesService;

  beforeEach(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'lilka-dotagents-tools-'));
    previousHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = join(sandbox, 'agents');
    const dataSource = {
      getRepository: () => ({ findOneBy: async () => ({ id: projectId, localFolderPath: join(sandbox, 'project') }) }),
    };
    const registry = {
      values: () => [
        {
          name: 'file_read',
          description: 'Read a file',
          group: 'filesystem',
          parametersSchema: { type: 'object', properties: {} },
          execute: async () => 'content',
        },
        { name: 'run_shell', description: 'Run a command', group: 'shell', parametersSchema: { type: 'object', properties: {} } },
        { name: 'ephemeral', description: 'Never persisted', group: 'ai', persist: false },
      ],
    };
    service = new DotAgentsToolFilesService(dataSource as never, registry as never);
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousHome;
    await rm(sandbox, { recursive: true, force: true });
  });

  it('restores default core packs into the user tools root', async () => {
    const result = await service.restoreDefaults();
    expect(result.totalTools).toBe(2);

    const listed = await service.list(null);
    expect(listed.packs.map((pack) => pack.slug).sort()).toEqual(['filesystem', 'shell']);
    expect(listed.tools.map((tool) => tool.slug).sort()).toEqual(['file_read', 'run_shell']);
    expect(listed.tools.find((tool) => tool.slug === 'file_read')?.packSlug).toBe('filesystem');
    // The executable function is mirrored next to the YAML and round-trips to the editor.
    const source = await readFile(join(sandbox, 'agents', 'tools', 'filesystem', 'file_read.ts'), 'utf8');
    expect(source).toContain('export const parameters =');
    expect(source).toContain('export const execute =');
    expect(listed.tools.find((tool) => tool.slug === 'file_read')?.sourceFiles?.['file_read.ts']).toContain('Lilka native tool: file_read');
    // Tools without an inline executor stay YAML-only instead of shipping a stub.
    await expect(readFile(join(sandbox, 'agents', 'tools', 'shell', 'run_shell.ts'), 'utf8')).rejects.toThrow();
  });

  it('saves, overrides and deletes project-scoped tools', async () => {
    const saved = await service.saveTool({
      scope: 'project',
      projectId,
      packSlug: 'custom',
      slug: 'my-tool',
      definition: { kind: 'smart', name: 'my-tool', description: 'Custom tool' },
    });
    expect(saved.relativePath).toBe('.agents/tools/custom/my-tool.yaml');

    const listed = await service.list(projectId);
    expect(listed.tools.some((tool) => tool.scope === 'project' && tool.slug === 'my-tool')).toBe(true);

    await service.deleteTool({ scope: 'project', projectId, packSlug: 'custom', slug: 'my-tool' });
    const afterDelete = await service.list(projectId);
    expect(afterDelete.tools.some((tool) => tool.slug === 'my-tool')).toBe(false);
  });

  it('round-trips the TS implementation files that belong to a tool', async () => {
    await service.saveTool({
      scope: 'project',
      projectId,
      packSlug: 'custom',
      slug: 'my-tool',
      definition: { kind: 'script', name: 'my-tool', description: 'Custom tool' },
      sourceFiles: { 'my-tool.ts': 'export default async function run() { return 1; }', 'my-tool.test.ts': '// test' },
    });

    const listed = await service.list(projectId);
    const tool = listed.tools.find((entry) => entry.slug === 'my-tool');
    expect(tool?.sourceFiles).toEqual({
      'my-tool.test.ts': '// test',
      'my-tool.ts': 'export default async function run() { return 1; }',
    });

    // A file that does not belong to the tool is rejected instead of silently ignored.
    await expect(
      service.saveTool({
        scope: 'project',
        projectId,
        packSlug: 'custom',
        slug: 'my-tool',
        definition: { kind: 'script', name: 'my-tool', description: 'Custom tool' },
        sourceFiles: { 'another-tool.ts': 'nope' },
      }),
    ).rejects.toThrow('INVALID_SOURCE_FILE:another-tool.ts');

    await service.saveTool({
      scope: 'project',
      projectId,
      packSlug: 'custom',
      slug: 'my-tool',
      definition: { kind: 'script', name: 'my-tool', description: 'Custom tool' },
      removeSourceFiles: ['my-tool.test.ts'],
    });
    const afterRemove = await service.list(projectId);
    expect(afterRemove.tools.find((entry) => entry.slug === 'my-tool')?.sourceFiles).toEqual({
      'my-tool.ts': 'export default async function run() { return 1; }',
    });
  });

  it('stores packs and lists official entries with install state', async () => {
    const pack = await service.savePack({ scope: 'user', projectId: null, slug: 'ops', definition: { name: 'Ops', description: 'Ops tools' } });
    expect(pack.slug).toBe('ops');

    const official = await service.listOfficialPacks(null);
    expect(official.map((item) => item.slug)).toEqual(['filesystem', 'shell']);
    expect(official.every((item) => item.installedInUser === false)).toBe(true);

    await service.restoreDefaults();
    const afterRestore = await service.listOfficialPacks(null);
    expect(afterRestore.every((item) => item.installedInUser === true)).toBe(true);

    await service.deletePack({ scope: 'user', projectId: null, slug: 'ops' });
    expect((await service.list(null)).packs.some((item) => item.slug === 'ops')).toBe(false);
  });
});
