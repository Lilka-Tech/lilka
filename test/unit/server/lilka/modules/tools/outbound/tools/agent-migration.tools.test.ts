import { afterEach, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AgentMigrationTools } from '@/server/lilka/tools/outbound/tools/lilka/agent-migration.tools';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.promises.rm(directory, { recursive: true, force: true })));
});

describe('AgentMigrationTools', () => {
  it('discovers project instructions and complete skill packages without reading secrets', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lilka-agent-migration-'));
    temporaryDirectories.push(root);
    await fs.promises.mkdir(path.join(root, '.claude', 'skills', 'release', 'references'), { recursive: true });
    await fs.promises.writeFile(path.join(root, 'AGENTS.md'), '# Project rules');
    await fs.promises.writeFile(path.join(root, '.claude', 'skills', 'release', 'SKILL.md'), '# Release');
    await fs.promises.writeFile(path.join(root, '.claude', 'skills', 'release', 'references', 'flow.md'), 'Deploy safely');
    await fs.promises.writeFile(path.join(root, '.claude', 'skills', 'release', '.env'), 'TOKEN=secret');

    const definitions = new Map<string, { execute?: (input: Record<string, unknown>) => Promise<unknown> }>();
    const tools = new AgentMigrationTools(
      { register: (name: string, definition: never) => definitions.set(name, definition) } as never,
      { findById: async () => ({ id: 'project-1', localFolderPath: root }) } as never,
    );
    tools.registerAll();

    const result = (await definitions.get('discover_agent_migration_sources')?.execute?.({
      includeGlobal: false,
      __activeProjectId: 'project-1',
    })) as { artifacts: Array<{ kind: string; name: string; files: Array<{ path: string; content: string }> }>; summary: { omittedFiles: number } };

    expect(result.artifacts.some((item) => item.kind === 'instructions' && item.name === 'AGENTS.md')).toBe(true);
    const skill = result.artifacts.find((item) => item.kind === 'skill' && item.name === 'release');
    expect(skill?.files.map((file) => file.path).sort()).toEqual(['SKILL.md', 'references/flow.md']);
    expect(JSON.stringify(result)).not.toContain('TOKEN=secret');
    expect(result.summary.omittedFiles).toBeGreaterThan(0);
  });

  it('requires the active project boundary', async () => {
    const definitions = new Map<string, { execute?: (input: Record<string, unknown>) => Promise<unknown> }>();
    const tools = new AgentMigrationTools(
      { register: (name: string, definition: never) => definitions.set(name, definition) } as never,
      { findById: async () => null } as never,
    );
    tools.registerAll();

    await expect(definitions.get('discover_agent_migration_sources')?.execute?.({ includeGlobal: false })).rejects.toThrow(
      'Agent migration requires an active project',
    );
  });
});
