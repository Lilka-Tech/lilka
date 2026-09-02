import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { NativePluginService } from '@/server/lilka/plugins/domain/services/native-plugin.service';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { createTestApp, modules } from '../setup';

const fixturePath = path.join(__dirname, '../../../../fixtures/plugins/claude-hooks-plugin');

let app: any;
let plugins: NativePluginService;
let queryTriggers: QueryTriggersUseCase;
let projectId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.plugins, modules.projects]));
  plugins = app.get(NativePluginService);
  queryTriggers = app.get(QueryTriggersUseCase);
  const project = await app.get(EnsureDefaultProjectUseCase).execute();
  projectId = project.id;
});

afterAll(async () => {
  await app.close();
});

describe('Native plugin hook trigger projections', () => {
  it('imports Claude hooks and projects supported bindings to inactive Lilka triggers', async () => {
    const imported = await plugins.import(fixturePath, 'project', projectId, 'claude');
    expect(imported.status).toBe('review-required');
    const hookComponents = imported.components.filter((component) => component.kind === 'hook');
    expect(hookComponents.some((component) => component.config.triggerType === TriggerType.AGENT_RESPONSE_COMPLETE)).toBe(true);
    expect(hookComponents.some((component) => component.config.triggerType === TriggerType.CONVERSATION_END)).toBe(true);
    expect(hookComponents.some((component) => component.config.nativeEvent === 'SessionStart' && component.compatibility === 'unsupported')).toBe(true);

    const trusted = await plugins.setTrust(imported.id, true);
    expect(trusted.trusted).toBe(true);
    const projectedHooks = trusted.components.filter((component) => component.kind === 'hook' && component.projectionType === 'trigger');
    expect(projectedHooks.length).toBe(2);

    const triggers = await queryTriggers.execute(projectId);
    const importedTriggers = triggers.filter((trigger) => projectedHooks.some((component) => component.projectionId === trigger.id));
    expect(importedTriggers).toHaveLength(2);
    expect(importedTriggers.every((trigger) => trigger.isActive === false)).toBe(true);
    expect(importedTriggers.some((trigger) => trigger.type === TriggerType.AGENT_RESPONSE_COMPLETE)).toBe(true);
    expect(importedTriggers.some((trigger) => trigger.type === TriggerType.CONVERSATION_END)).toBe(true);
  });
});
