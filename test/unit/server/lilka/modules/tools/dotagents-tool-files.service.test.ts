import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';

const projectId = '00000000-0000-4000-8000-000000000001';

describe('DotAgentsToolFilesService (TS-first)', () => {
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
    const sdkSync = new DotAgentsSdkSyncService();
    await sdkSync.syncUserSdk(process.env.LILKA_AGENTS_HOME);
    service = new DotAgentsToolFilesService(dataSource as never, registry as never, sdkSync);
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousHome;
    await rm(sandbox, { recursive: true, force: true });
  });

  it('restores default TS core packs into the user tools root', async () => {
    const result = await service.restoreDefaults();
    expect(result.totalTools).toBe(2);

    const listed = await service.list(null);
    expect(listed.packs.map((pack) => pack.slug).sort()).toEqual(['filesystem', 'shell']);
    expect(listed.tools.map((tool) => tool.slug).sort()).toEqual(['file_read', 'run_shell']);
    expect(listed.tools.find((tool) => tool.slug === 'file_read')?.packSlug).toBe('filesystem');

    const source = await readFile(join(sandbox, 'agents', 'tools', 'filesystem', 'file_read.ts'), 'utf8');
    expect(source).toContain("from '@dotagents/sdk'");
    expect(source).toContain('defineTool(');
  });

  it('saves, links, and deletes TS project-scoped tools', async () => {
    const saved = await service.saveToolSource({
      scope: 'project',
      projectId,
      packSlug: 'custom',
      slug: 'my_tool',
      source: `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'my_tool',
  description: 'Custom tool',
  input: z.object({}),
  async execute() { return { ok: true }; },
});
`,
    });
    expect(saved.relativePath).toBe('.agents/tools/custom/my_tool.ts');

    const listed = await service.list(projectId);
    expect(listed.tools.some((tool) => tool.scope === 'project' && tool.slug === 'my_tool')).toBe(true);

    await service.deleteTool({ scope: 'project', projectId, packSlug: 'custom', slug: 'my_tool' });
    const afterDelete = await service.list(projectId);
    expect(afterDelete.tools.some((tool) => tool.slug === 'my_tool')).toBe(false);
  });

  it('round-trips companion TS helper files that belong to a tool', async () => {
    const baseSource = `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'my_tool',
  description: 'Custom tool',
  input: z.object({}),
  async execute() { return 1; },
});
`;
    await service.saveToolSource({
      scope: 'project',
      projectId,
      packSlug: 'custom',
      slug: 'my_tool',
      source: baseSource,
      extraFiles: { 'my_tool.helper.ts': 'export const n = 1;\n' },
    });

    const listed = await service.list(projectId);
    const tool = listed.tools.find((entry) => entry.slug === 'my_tool');
    expect(tool?.sourceFiles?.['my_tool.helper.ts']).toBe('export const n = 1;\n');

    await expect(
      service.saveToolSource({
        scope: 'project',
        projectId,
        packSlug: 'custom',
        slug: 'my_tool',
        source: baseSource,
        extraFiles: { 'another_tool.ts': 'nope' },
      }),
    ).rejects.toThrow('INVALID_SOURCE_FILE:another_tool.ts');

    await service.saveToolSource({
      scope: 'project',
      projectId,
      packSlug: 'custom',
      slug: 'my_tool',
      source: baseSource,
      removeSourceFiles: ['my_tool.helper.ts'],
    });
    const afterRemove = await service.list(projectId);
    expect(afterRemove.tools.find((entry) => entry.slug === 'my_tool')?.sourceFiles).toEqual({
      'my_tool.ts': baseSource,
    });
  });

  it('stores TS packs and lists official entries with install state', async () => {
    const pack = await service.savePackSource({
      scope: 'user',
      projectId: null,
      slug: 'ops',
      source: `import { defineToolPack } from '@dotagents/sdk';
export default defineToolPack({ slug: 'ops', name: 'Ops', description: 'Ops tools', tools: [] });
`,
    });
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

  it('physically clones global reference tools and packs into ./.agents/tools/ without @agents re-export stubs', async () => {
    await service.restoreDefaults();

    const clonedTool = await service.linkGlobalTool({
      projectId,
      globalPackSlug: 'filesystem',
      globalToolSlug: 'file_read',
    });
    expect(clonedTool.scope).toBe('project');
    expect(clonedTool.linkKind).toBe('local');
    expect(clonedTool.source).toContain('defineTool(');
    expect(clonedTool.source).not.toContain("from '@agents/tools/");

    const clonedPack = await service.linkGlobalPack({
      projectId,
      packSlug: 'shell',
    });
    expect(clonedPack.scope).toBe('project');
    expect(clonedPack.source).toContain('defineToolPack(');
    expect(clonedPack.source).not.toContain("from '@agents/tools/");
    const clonedShellTool = await readFile(join(sandbox, 'project', '.agents', 'tools', 'shell', 'run_shell.ts'), 'utf8');
    expect(clonedShellTool).toContain('defineTool(');

    const bulk = await service.cloneAllGlobalToolsToProject({ projectId, overwriteExisting: false });
    expect(bulk.files).toBe(0);

    // Zero .sdk/, node_modules/, or tsconfig.json created in user or project .agents/
    expect(existsSync(join(sandbox, 'agents', '.sdk'))).toBe(false);
    expect(existsSync(join(sandbox, 'agents', 'node_modules'))).toBe(false);
    expect(existsSync(join(sandbox, 'agents', 'tsconfig.json'))).toBe(false);
    expect(existsSync(join(sandbox, 'project', '.agents', '.sdk'))).toBe(false);
    expect(existsSync(join(sandbox, 'project', '.agents', 'node_modules'))).toBe(false);
    expect(existsSync(join(sandbox, 'project', '.agents', 'tsconfig.json'))).toBe(false);
  });
});
