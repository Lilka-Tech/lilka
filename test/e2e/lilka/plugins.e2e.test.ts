import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { PluginsModule } from '@/server/lilka/plugins/plugins.module';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { createE2EApp, e2eModules } from './setup';

const fixturePath = path.join(__dirname, '../../fixtures/plugins/claude-hooks-plugin');

let app: any;
let plugins: NativePluginService;
let queryTriggers: QueryTriggersUseCase;
let projectId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.projects, PluginsModule, e2eModules.triggers, e2eModules.agents, e2eModules.commands]));
  plugins = app.get(NativePluginService);
  queryTriggers = app.get(QueryTriggersUseCase);
  const project = await app.get(EnsureDefaultProjectUseCase).execute();
  projectId = project.id;
});

afterAll(async () => {
  await app.close();
});

describe('Plugin hook import E2E', () => {
  it('imports a Claude plugin fixture and projects mapped hooks as inactive triggers', async () => {
    const imported = await plugins.import(fixturePath, 'project', projectId, 'claude');
    const trusted = await plugins.setTrust(imported.id, true);
    const triggerComponents = trusted.components.filter((component) => component.projectionType === 'trigger');
    expect(triggerComponents.length).toBe(2);

    const triggers = await queryTriggers.execute(projectId);
    const mapped = triggers.filter((trigger) => triggerComponents.some((component) => component.projectionId === trigger.id));
    expect(mapped.some((trigger) => trigger.type === TriggerType.AGENT_RESPONSE_COMPLETE)).toBe(true);
    expect(mapped.some((trigger) => trigger.type === TriggerType.CONVERSATION_END)).toBe(true);
    expect(mapped.every((trigger) => trigger.isActive === false)).toBe(true);
  });
});
