import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HookBundleInstallationService } from '@/server/lilka/hooks/application/services/hook-bundle-installation.service';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { parseHookBindingsYaml, parseHookLockfileYaml } from '@/server/shared/dotagents';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const hookYaml = (name: string) => `schema: 1
name: ${name}
event: tool_calling_after
scope: project
steps:
  - name: audit
    action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`;

const manifest = (version = '1.2.0') => ({
  schema: 1 as const,
  name: 'claude-bundle',
  version,
  description: 'Claude Code hooks',
  dialect: 'claude-code' as const,
  capabilities: [],
  hooks: [{ name: 'audit', file: 'hooks/audit.yaml' }],
  files: [],
  tags: [],
});

describe('HookBundleInstallationService', () => {
  let db: DataSource;
  let workspace: string;
  let projectId: string;
  let agentId: string;
  let installer: HookBundleInstallationService;
  const agentName = 'Bundle agent';
  const hooksRoot = () => join(workspace, '.agents', 'hooks');

  beforeAll(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
    workspace = await mkdtemp(join(tmpdir(), 'lilka-hook-install-'));
    projectId = randomUUID();
    agentId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Install project', ownerId: randomUUID(), localFolderPath: workspace });
    await db.getRepository(AgentEntity).save({ id: agentId, name: agentName, scopeProjectId: projectId });
    installer = new HookBundleInstallationService(db, new HookDotAgentsService(db));
  });

  afterAll(async () => {
    await db.destroy();
    await rm(workspace, { recursive: true, force: true });
  });

  it('writes the bundle, locks it, binds it to an agent and materializes its hooks', async () => {
    const result = await installer.install({ projectId, manifest: manifest(), files: { 'hooks/audit.yaml': hookYaml('audit') }, agentName });

    expect(result.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(result.path).toBe(join('packages', 'claude-bundle', '1.2.0'));
    expect(await readFile(join(hooksRoot(), 'packages', 'claude-bundle', '1.2.0', 'bundle.yaml'), 'utf8')).toContain('name: claude-bundle');
    expect(await readFile(join(hooksRoot(), 'packages', 'claude-bundle', '1.2.0', 'hooks', 'audit.yaml'), 'utf8')).toContain('name: audit');

    const lockfile = parseHookLockfileYaml(await readFile(join(hooksRoot(), 'hooks.lock.yaml'), 'utf8'));
    expect(lockfile.packages).toMatchObject([{ name: 'claude-bundle', version: '1.2.0', digest: result.digest, path: result.path }]);

    const bindings = parseHookBindingsYaml(await readFile(join(hooksRoot(), 'bindings.yaml'), 'utf8'));
    expect(bindings.agents?.[agentName]).toMatchObject({ bundles: [{ name: 'claude-bundle', version: '1.2.0' }], resolution: 'compose' });

    const rows = await db.getRepository(HookDefinitionEntity).find({ where: { ownerType: 'agent', ownerId: agentId } });
    expect(rows).toHaveLength(1);
  });

  it('replaces the locked version when installing an upgrade', async () => {
    await installer.install({ projectId, manifest: manifest('2.0.0'), files: { 'hooks/audit.yaml': hookYaml('audit-v2') }, agentName });

    const lockfile = parseHookLockfileYaml(await readFile(join(hooksRoot(), 'hooks.lock.yaml'), 'utf8'));
    expect(lockfile.packages.map((entry) => entry.version)).toEqual(['2.0.0']);
    const bindings = parseHookBindingsYaml(await readFile(join(hooksRoot(), 'bindings.yaml'), 'utf8'));
    expect(bindings.agents?.[agentName].bundles).toEqual([{ name: 'claude-bundle', version: '2.0.0' }]);
  });

  it('rejects a manifest whose hook file is missing', async () => {
    await expect(installer.install({ projectId, manifest: manifest('3.0.0'), files: {}, agentName })).rejects.toThrow('HOOK_BUNDLE_FILE_NOT_FOUND');
  });
});
