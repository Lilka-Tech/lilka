import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const DIGEST = `sha256:${'0'.repeat(64)}`;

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

const bundleYaml = (name: string) => `schema: 1
name: ${name}
version: 1.0.0
dialect: claude-code
hooks:
  - name: audit
    file: hooks/audit.yaml
`;

async function writeBundle(workspace: string, name: string): Promise<void> {
  const root = join(workspace, '.agents', 'hooks', 'packages', name, '1.0.0');
  await mkdir(join(root, 'hooks'), { recursive: true });
  await writeFile(join(root, 'bundle.yaml'), bundleYaml(name));
  await writeFile(join(root, 'hooks', 'audit.yaml'), hookYaml(`${name}-audit`));
}

describe('Hook bundle import', () => {
  let db: DataSource;
  let workspace: string;
  let projectId: string;
  let service: HookDotAgentsService;
  const userId = randomUUID();
  const composedAgentId = randomUUID();
  const overridingAgentId = randomUUID();

  beforeAll(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
    workspace = await mkdtemp(join(tmpdir(), 'lilka-hook-bundle-'));
    projectId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Bundle project', ownerId: userId, localFolderPath: workspace });
    await db.getRepository(AgentEntity).save({ id: composedAgentId, name: 'Composed agent', scopeProjectId: projectId });
    await db.getRepository(AgentEntity).save({ id: overridingAgentId, name: 'Overriding agent', scopeProjectId: projectId });

    await writeBundle(workspace, 'project-bundle');
    await writeBundle(workspace, 'agent-bundle');
    await writeFile(
      join(workspace, '.agents', 'hooks', 'hooks.lock.yaml'),
      `schema: 1
packages:
  - name: project-bundle
    version: 1.0.0
    digest: ${DIGEST}
    path: packages/project-bundle/1.0.0
  - name: agent-bundle
    version: 1.0.0
    digest: ${DIGEST}
    path: packages/agent-bundle/1.0.0
`,
    );
    await writeFile(
      join(workspace, '.agents', 'hooks', 'bindings.yaml'),
      `schema: 1
project:
  bundles:
    - name: project-bundle
agents:
  Composed agent:
    bundles:
      - name: agent-bundle
    resolution: compose
  Overriding agent:
    bundles:
      - name: agent-bundle
    resolution: override
`,
    );
    service = new HookDotAgentsService(db);
  });

  afterAll(async () => {
    await db.destroy();
    await rm(workspace, { recursive: true, force: true });
  });

  const sourcesByOwner = async () => {
    const rows = await db.getRepository(HookDefinitionEntity).find({ where: { ownerType: 'agent' }, relations: { actions: true } });
    return Object.fromEntries(
      [composedAgentId, overridingAgentId].map((owner) => [
        owner,
        rows
          .filter((row) => row.ownerId === owner)
          .map((row) => row.migrationSource?.id)
          .sort(),
      ]),
    );
  };

  it('materializes bundles per agent, inheriting the project scope unless the agent overrides', async () => {
    const result = await service.importAll(projectId, { userOwnerId: userId });

    expect(result.diagnostics).toEqual([]);
    expect(await sourcesByOwner()).toEqual({
      [composedAgentId]: ['agent-bundle/audit', 'project-bundle/audit'],
      [overridingAgentId]: ['agent-bundle/audit'],
    });
  });

  it('is idempotent across boots', async () => {
    await service.importAll(projectId, { userOwnerId: userId });
    const before = await db.getRepository(HookDefinitionEntity).count();
    await service.importAll(projectId, { userOwnerId: userId });
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(before);
    expect(await sourcesByOwner()).toEqual({
      [composedAgentId]: ['agent-bundle/audit', 'project-bundle/audit'],
      [overridingAgentId]: ['agent-bundle/audit'],
    });
  });

  it('installs the SQLite defaults into .agents once, then leaves YAML authoritative', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-hook-install-'));
    const projectId = randomUUID();
    try {
      await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Install project', ownerId: userId, localFolderPath: workspace });
      await service.importPortable({ projectId, name: 'legacy.yaml', yaml: hookYaml('legacy-hook'), userOwnerId: userId });

      expect(await service.exportIfUninitialized(projectId)).toEqual({ exported: 1 });
      expect(await readFile(join(workspace, '.agents', 'hooks', 'legacy.yaml'), 'utf8')).toContain('event: tool_calling_after');
      // The directory now exists: later boots never resurrect a deleted file.
      expect(await service.exportIfUninitialized(projectId)).toBeNull();

      const before = await db.getRepository(HookDefinitionEntity).count();
      const imported = await service.importAll(projectId, { userOwnerId: userId });
      expect(imported.diagnostics).toEqual([]);
      expect(await db.getRepository(HookDefinitionEntity).count()).toBe(before);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('reports a bundle that is bound but not installed', async () => {
    await writeFile(
      join(workspace, '.agents', 'hooks', 'bindings.yaml'),
      `schema: 1
agents:
  Composed agent:
    bundles:
      - name: missing-bundle
`,
    );

    const result = await service.importAll(projectId, { userOwnerId: userId });

    expect(result.diagnostics).toContainEqual({ name: 'missing-bundle', error: 'HOOK_BUNDLE_NOT_INSTALLED' });
  });
});
