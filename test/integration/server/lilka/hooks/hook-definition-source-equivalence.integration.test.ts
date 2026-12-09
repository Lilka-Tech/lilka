import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { EffectiveHookPlanResolver } from '@/server/lilka/hooks/application/planning/effective-hook-plan-resolver';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { DotAgentsHookDefinitionSource } from '@/server/lilka/hooks/outbound/sources/dotagents-hook-definition.source';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const hookYaml = `schema: 1
name: equivalence
event: tool_calling_after
scope: project
order: 3
steps:
  - name: audit
    action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
  - name: parallel-audit
    parallel: true
    action:
      kind: command
      argv: ['echo', '{{tool.name}}']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
      input: '{{event.json}}'
`;

it('produces the same effective hook plan from files and from SQLite', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'lilka-hook-equivalence-'));
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  try {
    const userId = randomUUID();
    const projectId = randomUUID();
    const agentId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Equivalence', ownerId: userId, localFolderPath: workspace });
    await db.getRepository(AgentEntity).save({ id: agentId, name: 'Equivalence agent', scopeProjectId: projectId });
    await mkdir(join(workspace, '.agents', 'hooks'), { recursive: true });
    await writeFile(join(workspace, '.agents', 'hooks', 'equivalence.yaml'), hookYaml);

    const imported = await new HookDotAgentsService(db).importAll(projectId, { userOwnerId: userId });
    expect(imported.diagnostics).toEqual([]);

    const owners = { user: userId, project: projectId, agent: agentId };
    const repository = new HookConfigurationRepository(db);
    const fromSqlite = (await Promise.all((['user', 'project', 'agent'] as const).map((owner) => repository.listForOwner(owner, owners[owner])))).flat();
    const source = new DotAgentsHookDefinitionSource({
      roots: async () => [
        { scope: 'project', root: join(workspace, '.agents') },
        { scope: 'user', root: join(workspace, 'user-agents') },
      ],
      owners: () => owners,
    });
    const fromFiles = (await Promise.all((['user', 'project', 'agent'] as const).map((owner) => source.listForOwner(owner, owners[owner])))).flat();

    expect(fromFiles).toHaveLength(1);
    expect(fromSqlite).toHaveLength(1);

    const resolve = (definitions: unknown[]) =>
      new EffectiveHookPlanResolver().resolve({
        event: 'tool_calling_after',
        owners,
        metadata: { tool: { name: 'edit_file' } },
        definitions: definitions as never,
      });
    const normalize = (plan: ReturnType<EffectiveHookPlanResolver['resolve']>) => ({
      event: plan.event,
      definitions: plan.definitions.map((definition) => ({
        ownerType: definition.ownerType,
        ownerId: definition.ownerId,
        order: definition.order,
        actions: definition.actions.map((action) => ({
          order: action.order,
          parallel: action.parallel,
          applicable: action.applicable,
          // Action ids are runtime identities (random on import, derived from files).
          config: Object.fromEntries(Object.entries(action.config as Record<string, unknown>).filter(([key]) => key !== 'id')),
          failurePolicy: action.failurePolicy,
        })),
      })),
    });

    expect(normalize(resolve(fromFiles))).toEqual(normalize(resolve(fromSqlite)));
  } finally {
    await db.destroy();
    await rm(workspace, { recursive: true, force: true });
  }
});
