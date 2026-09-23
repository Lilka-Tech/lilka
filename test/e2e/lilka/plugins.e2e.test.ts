import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { DataSource } from 'typeorm';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { PluginsModule } from '@/server/lilka/plugins/plugins.module';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { createE2EApp, e2eModules } from './setup';

const fixturePath = path.join(__dirname, '../../fixtures/plugins/claude-hooks-plugin');

let app: any;
let plugins: NativePluginService;
let dataSource: DataSource;
let projectId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.projects, PluginsModule, e2eModules.triggers, e2eModules.agents, e2eModules.commands]));
  plugins = app.get(NativePluginService);
  dataSource = app.get(DataSource);
  const project = await app.get(EnsureDefaultProjectUseCase).execute();
  projectId = project.id;
});

afterAll(async () => {
  await app.close();
});

describe('Plugin hook import E2E', () => {
  it('imports a Claude plugin fixture as disabled scoped Hooks with Agent Actions', async () => {
    const imported = await plugins.import(fixturePath, 'project', projectId, 'claude');
    const trusted = await plugins.setTrust(imported.id, true);
    const hookComponents = trusted.components.filter((component) => component.projectionType === 'hook');
    expect(hookComponents.length).toBe(2);

    const definitions = await dataSource
      .getRepository(HookDefinitionEntity)
      .find({ where: { ownerType: 'project', ownerId: projectId }, relations: { actions: true } });
    const mapped = definitions.filter((definition) => hookComponents.some((component) => component.projectionId === definition.id));
    expect(mapped.map((definition) => `${definition.boundary}.${definition.phase}`).sort()).toEqual(['run.after', 'tool.after']);
    expect(mapped.every((definition) => definition.enabled === false)).toBe(true);
    expect(mapped.every((definition) => definition.actions.length === 1 && definition.actions[0]?.kind === 'agent')).toBe(true);
    expect(await dataSource.getRepository(HookActionEntity).count()).toBeGreaterThanOrEqual(2);
  });
});
