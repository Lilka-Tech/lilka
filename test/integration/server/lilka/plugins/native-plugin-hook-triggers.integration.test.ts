import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DataSource } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { PluginAgentBindingEntity } from '@/server/lilka/plugins/domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from '@/server/lilka/plugins/domain/entities/plugin-component.entity';
import { PluginResponseSchema } from '@/server/lilka/plugins/inbound/plugin.dto';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillFilesystemContract } from '@/server/lilka/skills/domain/contracts/skill-filesystem.contract';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { createTestApp, modules } from '../setup';

const fixturePath = path.join(__dirname, '../../../../fixtures/plugins/claude-hooks-plugin');

let app: any;
let plugins: NativePluginService;
let projectId: string;
const skillsRoot = mkdtempSync(path.join(tmpdir(), 'lilka-plugin-skills-'));

beforeAll(async () => {
  ({ app } = await createTestApp([modules.plugins, modules.projects]));
  (app.get(SkillFilesystemContract) as any).skillsDir = skillsRoot;
  plugins = app.get(NativePluginService);
  const projects = app.get(DataSource).getRepository(ProjectEntity);
  const project = (await projects.find())[0] ?? (await projects.save({ name: 'Native plugin hook fixture' }));
  projectId = project.id;
});

afterAll(async () => {
  await app.close();
  rmSync(skillsRoot, { recursive: true, force: true });
});

describe('Native plugin Hook projections', () => {
  it('reports a legacy behavior package without activating legacy settings', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lilka-plugin-legacy-package-'));
    try {
      mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
      writeFileSync(
        path.join(root, '.claude-plugin/plugin.json'),
        JSON.stringify({
          name: 'legacy-package',
          version: '1.0.0',
          systemBehaviors: { 'context-compression': { enabled: true, prompts: { systemPrompt: 'legacy' } } },
        }),
      );
      const inspection = await plugins.inspect(root, 'claude');
      expect(inspection.diagnostics).toContainEqual(expect.objectContaining({ code: 'plugin.legacy-behavior-package', path: 'manifest.systemBehaviors' }));
      const imported = await plugins.import(root, 'project', projectId, 'claude');
      expect(imported.components.some((component) => component.componentRef === 'package:system-behaviors')).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('imports Claude hooks as disabled Project Hook plans with Agent Actions', async () => {
    const imported = await plugins.import(fixturePath, 'project', projectId, 'claude');
    expect(imported.status).toBe('review-required');
    const hookComponents = imported.components.filter((component) => component.kind === 'hook');
    expect(hookComponents.some((component) => component.config.hookEvent === 'tool_calling_after')).toBe(true);
    expect(hookComponents.some((component) => component.config.hookEvent === 'session_end')).toBe(true);
    // SessionStart is now a supported native mapping (session_start), not unsupported metadata.
    expect(hookComponents.some((component) => component.config.nativeEvent === 'SessionStart' && component.config.hookEvent === 'session_start')).toBe(true);

    const trusted = await plugins.setTrust(imported.id, true);
    expect(trusted.trusted).toBe(true);
    // Regression: tRPC output DTO must accept projectionType: 'hook' returned by setTrust/listPlugins.
    const parsedTrusted = PluginResponseSchema.parse(trusted);
    const projectedHooks = parsedTrusted.components.filter((component) => component.kind === 'hook' && component.projectionType === 'hook');
    expect(projectedHooks.length).toBe(3);
    const dataSource = app.get(DataSource) as DataSource;
    for (const component of projectedHooks) {
      const definition = await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ id: component.projectionId! });
      const action = await dataSource.getRepository(HookActionEntity).findOneByOrFail({ hookDefinitionId: definition.id });
      expect(definition.event).toEqual(component.config.hookEvent);
      expect(definition.enabled).toBe(false);
      expect(action.config).toMatchObject({ kind: 'agent', inputTemplate: component.config.resumePrompt });
    }
  });

  it('rejects automatically projected components without creating an invalid agent permission', async () => {
    const imported = await plugins.import(fixturePath, 'project', projectId, 'claude');
    const trusted = await plugins.setTrust(imported.id, true);
    const automaticComponent = trusted.components.find((component) => component.kind === 'agent');
    expect(automaticComponent?.projectionId).toBeTruthy();

    await expect(plugins.bind(automaticComponent!.id, automaticComponent!.projectionId!)).rejects.toThrow(
      'is projected automatically and cannot be attached to an agent',
    );

    const dataSource = app.get(DataSource);
    expect(await dataSource.getRepository(PluginAgentBindingEntity).count({ where: { pluginId: imported.id } })).toBe(0);
    expect(await dataSource.getRepository(ToolCallPermissionEntity).count()).toBe(0);
  });
  it('rolls back every projection when a later MCP fails activation policy', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lilka-plugin-activation-'));
    try {
      cpSync(fixturePath, root, { recursive: true });
      writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: `atomic-${Date.now()}`, version: '1.0.0' }));
      writeFileSync(
        path.join(root, 'agents/runner.md'),
        '---\nname: Atomic Hook Runner\ndescription: Atomic runner\n---\nRun only explicit fixture instructions.',
      );
      mkdirSync(path.join(root, 'commands'), { recursive: true });
      writeFileSync(path.join(root, 'commands/check.md'), '---\ndescription: Atomic command\n---\nAtomic command content');
      mkdirSync(path.join(root, 'skills/check'), { recursive: true });
      writeFileSync(path.join(root, 'skills/check/SKILL.md'), '---\nname: atomic-skill\ndescription: Atomic skill\n---\nAtomic skill content');
      writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { invalid: { command: '/not/an/allowlisted/executable' } } }));
      const [imported, importedAgain] = await Promise.all([
        plugins.import(root, 'project', projectId, 'claude'),
        plugins.import(root, 'project', projectId, 'claude'),
      ]);
      expect(importedAgain.id).toBe(imported.id);
      expect(importedAgain.activeVersionId).toBe(imported.activeVersionId);
      const dataSource = app.get(DataSource) as DataSource;
      const repositories = [dataSource.getRepository(AgentEntity), dataSource.getRepository(CommandEntity), dataSource.getRepository(SkillEntity)];
      const before = await Promise.all(repositories.map((repository) => repository.count()));
      await expect(plugins.setTrust(imported.id, true)).rejects.toThrow('allowlisted executable');
      const components = await dataSource.getRepository(PluginComponentEntity).findBy({ pluginId: imported.id });
      expect(components.every((component) => component.projectionId === null)).toBe(true);
      expect(await Promise.all(repositories.map((repository) => repository.count()))).toEqual(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rolls back SQLite and created skill files after a late projection failure', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lilka-plugin-late-failure-'));
    const pluginInternals = plugins as unknown as { createProjection: (...args: unknown[]) => Promise<void> };
    const original = pluginInternals.createProjection;
    const failHook = (message: string) =>
      async function (this: unknown, ...args: unknown[]) {
        if ((args[2] as { kind?: string }).kind === 'hook') throw new Error(message);
        return original.apply(this, args);
      };
    try {
      cpSync(fixturePath, root, { recursive: true });
      writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: `late-${Date.now()}`, version: '1.0.0' }));
      writeFileSync(path.join(root, 'agents/runner.md'), '---\nname: Late Hook Runner\ndescription: Late runner\n---\nRun only explicit fixture instructions.');
      mkdirSync(path.join(root, 'skills/check'), { recursive: true });
      writeFileSync(path.join(root, 'skills/check/SKILL.md'), '---\nname: late-skill\ndescription: Late skill\n---\nLate skill content');
      const [imported, importedAgain] = await Promise.all([
        plugins.import(root, 'project', projectId, 'claude'),
        plugins.import(root, 'project', projectId, 'claude'),
      ]);
      expect(importedAgain.id).toBe(imported.id);
      expect(importedAgain.activeVersionId).toBe(imported.activeVersionId);
      const dataSource = app.get(DataSource) as DataSource;
      const repositories = [dataSource.getRepository(AgentEntity), dataSource.getRepository(SkillEntity)];
      const before = await Promise.all(repositories.map((repository) => repository.count()));
      pluginInternals.createProjection = failHook('Injected late hook failure');
      await expect(plugins.setTrust(imported.id, true)).rejects.toThrow('Injected late hook failure');
      expect(await Promise.all(repositories.map((repository) => repository.count()))).toEqual(before);
      const components = await dataSource.getRepository(PluginComponentEntity).findBy({ pluginId: imported.id });
      expect(components.every((component) => component.projectionId === null)).toBe(true);
      expect(existsSync(path.join(skillsRoot, 'projects', projectId, imported.components.find((component) => component.kind === 'skill')!.namespace))).toBe(
        false,
      );
      pluginInternals.createProjection = original;
      const retried = await plugins.setTrust(imported.id, true);
      expect(retried.status).toBe('active');
      const projected = retried.components.filter((component) => component.projectionType === 'hook');
      expect(projected).toHaveLength(3);
      expect(await dataSource.getRepository(HookDefinitionEntity).countBy({ ownerType: 'project', ownerId: projectId })).toBeGreaterThanOrEqual(3);
      const skillPath = path.join(skillsRoot, 'projects', projectId, retried.components.find((component) => component.kind === 'skill')!.namespace);
      expect(existsSync(skillPath)).toBe(true);
      const originalContent = readFileSync(path.join(skillPath, 'SKILL.md'), 'utf8');
      writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: imported.name, version: '2.0.0' }));
      writeFileSync(path.join(root, 'skills/check/SKILL.md'), '---\nname: late-skill\ndescription: Late skill\n---\nUpdated skill content');
      const update = await plugins.import(root, 'project', projectId, 'claude');
      expect(update.pendingVersionId).toBeTruthy();
      pluginInternals.createProjection = failHook('Injected late version failure');
      await expect(plugins.activateVersion(imported.id, update.pendingVersionId!)).rejects.toThrow('Injected late version failure');
      expect((await plugins.list()).find((item) => item.id === imported.id)!.activeVersionId).toBe(retried.activeVersionId);
      expect(readFileSync(path.join(skillPath, 'SKILL.md'), 'utf8')).toBe(originalContent);
      pluginInternals.createProjection = original;
      expect((await plugins.activateVersion(imported.id, update.pendingVersionId!)).version).toBe('2.0.0');
      expect(readFileSync(path.join(skillPath, 'SKILL.md'), 'utf8')).toContain('Updated skill content');

      await plugins.remove(imported.id);
      expect(existsSync(skillPath)).toBe(false);
      expect(
        (await dataSource.getRepository(PluginComponentEntity).findBy({ pluginId: imported.id })).every((component) => component.projectionId === null),
      ).toBe(true);
      const reimported = await plugins.import(root, 'project', projectId, 'claude');
      expect(reimported.id).toBe(imported.id);
      expect(reimported.status).toBe('review-required');
      expect(reimported.trusted).toBe(false);
      expect(reimported.pendingVersionId).toBe(update.pendingVersionId);
      expect(reimported.components.every((component) => component.projectionId === null)).toBe(true);
      expect(existsSync(skillPath)).toBe(false);
      expect((await plugins.list()).some((item) => item.id === imported.id)).toBe(true);
      const reactivated = await plugins.setTrust(imported.id, true);
      expect(reactivated.status).toBe('active');
      expect(readFileSync(path.join(skillPath, 'SKILL.md'), 'utf8')).toContain('Updated skill content');
    } finally {
      pluginInternals.createProjection = original;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('disables previously activated hooks and does not re-enable them implicitly', async () => {
    const plugin = (await plugins.list()).find((item) => item.name === 'hooks-demo')!;
    const dataSource = app.get(DataSource) as DataSource;
    const hook = plugin.components.find((component) => component.projectionType === 'hook')!;
    await dataSource.getRepository(HookDefinitionEntity).update(hook.projectionId!, { enabled: true });
    await plugins.setTrust(plugin.id, false);
    expect((await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ id: hook.projectionId! })).enabled).toBe(false);
    await plugins.setTrust(plugin.id, true);
    expect((await dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ id: hook.projectionId! })).enabled).toBe(false);
  });

  it('suspends existing bindings when a required secret is removed', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lilka-plugin-secret-'));
    const previousAllowlist = process.env.LILKA_MCP_STDIO_ALLOWLIST;
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    try {
      cpSync(fixturePath, root, { recursive: true });
      writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: `secret-${Date.now()}`, version: '1.0.0' }));
      writeFileSync(
        path.join(root, 'agents/runner.md'),
        '---\nname: Secret Hook Runner\ndescription: Secret runner\n---\nRun only explicit fixture instructions.',
      );
      writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { scoped: { command: 'node', env: { QA_API_KEY: '${QA_API_KEY}' } } } }));
      const [imported, importedAgain] = await Promise.all([
        plugins.import(root, 'project', projectId, 'claude'),
        plugins.import(root, 'project', projectId, 'claude'),
      ]);
      expect(importedAgain.id).toBe(imported.id);
      expect(importedAgain.activeVersionId).toBe(imported.activeVersionId);
      await plugins.setSecret(imported.id, 'QA_API_KEY', 'SYNTHETIC_PLUGIN_SECRET');
      const active = await plugins.setTrust(imported.id, true);
      const mcp = active.components.find((component) => component.kind === 'mcp')!;
      const agent = active.components.find((component) => component.projectionType === 'agent')!;
      const [binding, duplicate] = await Promise.all([plugins.bind(mcp.id!, agent.projectionId!), plugins.bind(mcp.id!, agent.projectionId!)]);
      expect(binding.id).toBe(duplicate.id);
      expect(binding.permissionId).toBe(duplicate.permissionId);
      expect(binding.active).toBe(true);
      const repository = app.get(AgentRepository) as AgentRepository;
      const hydrated = await repository.findAgentById(agent.projectionId! as never);
      expect(hydrated.toolCallPermissions?.some((perm) => perm.mcpId === mcp.projectionId)).toBe(true);
      expect((await plugins.bind(mcp.id!, agent.projectionId!)).permissionId).toBe(binding.permissionId);
      // Removing the access grant causes re-binding to repair it with a fresh permissionId.
      await app.get(DataSource).getRepository(ToolCallPermissionEntity).delete({
        agentId: agent.projectionId,
        mcpId: mcp.projectionId,
      });
      const repaired = await plugins.bind(mcp.id!, agent.projectionId!);
      expect(repaired.id).toBe(binding.id);
      expect(repaired.permissionId).not.toBe(binding.permissionId);
      const afterRepair = await repository.findAgentById(agent.projectionId! as never);
      expect(afterRepair.toolCallPermissions?.filter((perm) => perm.mcpId === mcp.projectionId)).toHaveLength(1);

      await plugins.deleteSecret(imported.id, 'QA_API_KEY');
      const bindings = await plugins.listAgentBindings(agent.projectionId!);
      expect(bindings.every((row) => !row.active && row.permissionId === null)).toBe(true);
      expect((await plugins.list()).find((item) => item.id === imported.id)!.status).toBe('review-required');
      const afterSuspend = await repository.findAgentById(agent.projectionId! as never);
      expect(afterSuspend.toolCallPermissions?.some((perm) => perm.mcpId === mcp.projectionId)).toBe(false);
    } finally {
      if (previousAllowlist === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
      else process.env.LILKA_MCP_STDIO_ALLOWLIST = previousAllowlist;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
