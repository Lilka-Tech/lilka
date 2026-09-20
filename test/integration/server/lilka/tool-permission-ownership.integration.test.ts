import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRouter } from '@/server/lilka/tool-call-permissions/inbound/routers/tool-call-permission.router';
import { ToolCallPermissionRepositoryAdapter } from '@/server/lilka/tool-call-permissions/outbound/adapters/tool-call-permission.repository.adapter';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { ToolPermissionAuditSeed } from '@/server/lilka/tools/outbound/bootstrap/tool-permission-audit.seed';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

const logger = { info() {}, warn() {}, debug() {} } as never;
const registry = {
  get: (name: string) => (name === 'selectable' ? { name, dbSource: 'internal' } : name === 'search_tools' ? { name, dbSource: 'internal' } : undefined),
};

it('direct router rejects foreign, automatic, incomplete, missing and unready tools without writing permissions', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [resolve('src/server/lilka/**/*.entity.ts'), resolve('src/server/lilka/**/*.entities.ts')],
    synchronize: true,
  }).initialize();
  try {
    const agent = await db.getRepository(AgentEntity).save({
      name: 'QA scope agent',
      description: 'QA',
      scopeProjectId: crypto.randomUUID() as never,
    });
    const tools = db.getRepository(ToolEntity);
    const base = {
      name: 'qa',
      description: 'QA',
      source: 'local',
      parametersSchema: {},
      kind: 'custom' as const,
      projectId: agent.scopeProjectId,
      runtimeName: 'qa',
      executor: {
        type: 'script',
        runtime: 'python',
        entrypoint: 'main.py',
        files: { 'main.py': 'print("qa")' },
      },
      status: 'ready' as const,
    };
    const valid = await tools.save({ ...base } as never);
    const foreign = await tools.save({
      ...base,
      name: 'foreign',
      runtimeName: 'foreign',
      projectId: crypto.randomUUID(),
    } as never);
    const automatic = await tools.save({
      ...base,
      name: 'search_tools',
      runtimeName: 'automatic',
      kind: 'builtin',
      projectId: null,
    } as never);
    const incomplete = await tools.save({
      ...base,
      name: 'incomplete',
      runtimeName: 'incomplete',
      executor: null,
    } as never);
    const unready = await tools.save({
      ...base,
      name: 'unready',
      runtimeName: 'unready',
      status: 'review-required',
    } as never);
    const permissions = db.getRepository(ToolCallPermissionEntity);
    const adapter = new ToolCallPermissionRepositoryAdapter(permissions, logger);
    const policy = new CapabilityPermissionPolicyService({ findById: (id: string) => tools.findOneBy({ id }) } as never, registry as never);
    const useCase = new GiveToolCallPermissionUseCase(logger, adapter, db.getRepository(AgentEntity), db.getRepository(SkillEntity), policy);
    const router = new ToolCallPermissionRouter(logger, useCase, {} as never);
    const granted = await router.giveToolCallPermission({
      agentId: agent.id,
      kind: ToolCallPermissionKind.TOOL,
      toolId: valid.id as never,
    });
    expect(granted.toolId).toBe(valid.id);
    for (const [id, message] of [
      [foreign.id, 'another project'],
      [automatic.id, 'automatic'],
      [incomplete.id, 'incomplete'],
      [unready.id, 'not ready'],
      [crypto.randomUUID(), 'Unknown tool'],
    ])
      await expect(
        router.giveToolCallPermission({
          agentId: agent.id,
          kind: ToolCallPermissionKind.TOOL,
          toolId: id as never,
        }),
      ).rejects.toThrow(message);
    await expect(
      router.giveToolCallPermission({
        agentId: crypto.randomUUID() as never,
        kind: ToolCallPermissionKind.TOOL,
        toolId: valid.id as never,
      }),
    ).rejects.toThrow('not found');
    expect(await permissions.count()).toBe(1);
  } finally {
    await db.destroy();
  }
});

it('quarantines only invalid legacy rows atomically and remains idempotent across database restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-permission-audit-'));
  let db: DataSource | undefined;
  try {
    db = await new DataSource({
      type: 'sqlite',
      database: join(root, 'db.sqlite'),
      entities: [],
    }).initialize();
    await db.query('CREATE TABLE agent_entity (id text PRIMARY KEY, scopeProjectId text)');
    await db.query("INSERT INTO agent_entity VALUES ('agent-a','project-a')");
    await db.query('CREATE TABLE tools (id text PRIMARY KEY, name text, kind text, projectId text, executor text, runtimeName text, source text)');
    for (const [id, name, kind, project, executor] of [
      ['same', 'qa', 'custom', 'project-a', '{}'],
      ['foreign', 'qa', 'custom', 'project-b', '{}'],
      ['incomplete', 'qa', 'custom', 'project-a', null],
      ['automatic', 'search_tools', 'builtin', null, null],
      ['valid', 'selectable', 'builtin', null, null],
      ['offline', 'plugin-temporarily-offline', 'builtin', null, null],
    ])
      await db.query('INSERT INTO tools VALUES (?,?,?,?,?,?,?)', [id, name, kind, project, executor, id, 'internal']);
    await db.query('CREATE TABLE tool_call_permission (id text PRIMARY KEY, agentId text, kind text, toolId text, mcpId text, skillId text)');
    for (const [id, agent, kind, tool] of [
      ['same', 'agent-a', 'tool', 'same'],
      ['foreign', 'agent-a', 'tool', 'foreign'],
      ['incomplete', 'agent-a', 'tool', 'incomplete'],
      ['automatic', 'agent-a', 'tool', 'automatic'],
      ['missing-tool', 'agent-a', 'tool', 'missing'],
      ['missing-agent', 'missing', 'tool', 'valid'],
      ['valid', 'agent-a', 'tool', 'valid'],
      ['offline', 'agent-a', 'tool', 'offline'],
      ['mcp', 'agent-a', 'mcp', null],
    ])
      await db.query('INSERT INTO tool_call_permission VALUES (?,?,?,?,NULL,NULL)', [id, agent, kind, tool]);
    const before = await db.query("SELECT * FROM tool_call_permission WHERE id IN ('same','valid','offline','mcp') ORDER BY id");
    await db.query(
      'CREATE TABLE lilka_tool_permission_quarantine (permissionId varchar PRIMARY KEY NOT NULL, reason text NOT NULL, originalRow text NOT NULL, quarantinedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    );
    await db.query(
      "CREATE TRIGGER reject_audit BEFORE INSERT ON lilka_tool_permission_quarantine WHEN NEW.permissionId='automatic' BEGIN SELECT RAISE(ABORT,'injected audit failure'); END",
    );
    await expect(new ToolPermissionAuditSeed(db, registry as never).audit()).rejects.toThrow('injected audit failure');
    expect((await db.query('SELECT * FROM tool_call_permission')).length).toBe(9);
    expect(await db.query('SELECT * FROM lilka_tool_permission_quarantine')).toEqual([]);
    await db.query('DROP TRIGGER reject_audit');
    expect(await new ToolPermissionAuditSeed(db, registry as never).audit()).toEqual({ quarantined: 5 });
    expect(await db.query('SELECT * FROM tool_call_permission ORDER BY id')).toEqual(before);
    const backups = await db.query('SELECT * FROM lilka_tool_permission_quarantine ORDER BY permissionId');
    expect(backups).toHaveLength(5);
    expect(JSON.parse(backups.find((x: any) => x.permissionId === 'foreign').originalRow).toolId).toBe('foreign');
    await db.destroy();
    db = await new DataSource({
      type: 'sqlite',
      database: join(root, 'db.sqlite'),
      entities: [],
    }).initialize();
    expect(await new ToolPermissionAuditSeed(db, registry as never).audit()).toEqual({ quarantined: 0 });
    expect(await db.query('SELECT * FROM tool_call_permission ORDER BY id')).toEqual(before);
    expect(await db.query('SELECT * FROM lilka_tool_permission_quarantine ORDER BY permissionId')).toEqual(backups);
  } finally {
    if (db?.isInitialized) await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
