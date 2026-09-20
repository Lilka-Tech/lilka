import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { AgentsMdReaderService } from '@/server/lilka/system-behaviors/application/services/agents-md-reader.service';

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

describe('AgentsMdReaderService', () => {
  it('reads only .agents/agents.md and ignores root AGENTS.md', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-agents-md-'));
    roots.push(root);
    await mkdir(join(root, '.agents'));
    await writeFile(join(root, 'AGENTS.md'), 'ignored');
    await writeFile(join(root, '.agents', 'agents.md'), 'portable');
    const result = await new AgentsMdReaderService().read({
      cwd: root,
    } as never);
    expect(result).toContain('portable');
    expect(result).not.toContain('ignored');
  });

  it('resolves agents.md from the root of a dedicated Harness repository', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-workspace-'));
    const dedicated = await mkdtemp(join(tmpdir(), 'lilka-dedicated-'));
    roots.push(workspace, dedicated);
    await writeFile(join(dedicated, 'agents.md'), 'dedicated instructions');
    const projects = {
      findOne: async () => ({
        id: 'project',
        localFolderPath: workspace,
        harnessRepositoryPath: dedicated,
      }),
    } as never;
    const result = await new AgentsMdReaderService(projects, new PortableRootResolver(), new PortableFilesystem()).read({
      projectId: 'project',
      hookEvent: 'SessionStart',
      cwd: workspace,
    });
    expect(result).toContain('dedicated instructions');
    expect(result).toContain('Harness repository/agents.md');
  });

  it('does not fall back when portable instructions are missing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-agents-md-'));
    roots.push(root);
    await writeFile(join(root, 'AGENTS.md'), 'legacy');
    expect(await new AgentsMdReaderService().read({ cwd: root } as never)).toBe('');
  });
});
