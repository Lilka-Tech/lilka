import { afterAll, beforeAll, expect, it } from 'bun:test';
import { TriggerTools } from '@/server/lilka/tools/outbound/tools/lilka/trigger.tools';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { createTriggersTestApp } from './triggers-test.setup';

let app: any;
const tools = new Map<string, any>();
const projectId = '10000000-0000-4000-8000-000000000001';
const targetId = '10000000-0000-4000-8000-000000000002';
const scope = { __activeProjectId: projectId, projectId: targetId };
beforeAll(async () => {
  ({ app } = await createTriggersTestApp());
  new TriggerTools(
    { register: (name: string, tool: any) => tools.set(name, tool) } as any,
    app.get(QueryTriggersUseCase),
    app.get(CreateTriggerUseCase),
    app.get(UpdateTriggerUseCase),
    app.get(DeleteTriggerUseCase),
    app.get(ChangeTriggerStatusUseCase),
    new WorkspaceToolsMappers(),
  ).registerAll();
});
afterAll(async () => {
  await app?.close();
});
it('persists, reads back and manages all six UI trigger types through native tools', async () => {
  const fixtures = [
    { type: 'file-watch', folderPath: '/tmp/lilka-trigger-fixture', agencyId: targetId, filePattern: '\\.md$' },
    { type: 'cron', cronExpression: '0 9 * * *', agentId: targetId, timezone: 'America/Sao_Paulo', runOnce: true, resumePrompt: 'Resume fixture' },
    { type: 'idle', idleDuration: '30m', agencyId: targetId, runOnce: true },
    { type: 'agency-task-complete', sourceAgencyId: targetId, agencyId: targetId },
    { type: 'recording-complete', agentId: targetId },
    { type: 'agent-response-complete', agencyId: targetId },
  ];
  const ids: string[] = [];
  for (const fixture of fixtures) {
    const result = await tools.get('create_trigger').execute({ ...scope, ...fixture, isActive: false, name: fixture.type });
    ids.push(result.id);
  }
  const saved = await tools.get('list_triggers').execute(scope);
  expect(saved).toHaveLength(6);
  for (const fixture of fixtures) expect(saved.find((trigger: any) => trigger.type === fixture.type)).toMatchObject({ ...fixture, projectId, isActive: false });
  await tools.get('update_trigger').execute({ ...scope, id: ids[2], idleDuration: '2h', runOnce: false });
  expect((await tools.get('list_triggers').execute(scope)).find((trigger: any) => trigger.id === ids[2])).toMatchObject({ idleDuration: '2h', runOnce: false });
  await tools.get('cancel_trigger').execute({ ...scope, id: ids[1] });
  await expect(tools.get('update_trigger').execute({ __activeProjectId: targetId, id: ids[0], name: 'foreign update' })).rejects.toThrow('not found');
  for (const id of ids) await tools.get('delete_trigger').execute({ ...scope, id });
  expect(await tools.get('list_triggers').execute(scope)).toEqual([]);
});
