import { afterAll, beforeAll, expect, it } from 'bun:test';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { createTriggersTestApp } from './triggers-test.setup';

let app: any;
let triggers: {
  list: (projectId: string) => Promise<any[]>;
  create: (projectId: string, input: Record<string, unknown>) => Promise<{ id: string }>;
  update: (projectId: string, input: Record<string, unknown>) => Promise<{ id: string }>;
  cancel: (projectId: string, input: Record<string, unknown>) => Promise<{ id: string }>;
  delete: (projectId: string, input: Record<string, unknown>) => Promise<{ id: string }>;
};
const projectId = '10000000-0000-4000-8000-000000000001';
const targetId = '10000000-0000-4000-8000-000000000002';

beforeAll(async () => {
  ({ app } = await createTriggersTestApp());
  const capabilities = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
    queryTriggers: app.get(QueryTriggersUseCase),
    createTrigger: app.get(CreateTriggerUseCase),
    updateTrigger: app.get(UpdateTriggerUseCase),
    deleteTrigger: app.get(DeleteTriggerUseCase),
    changeTriggerStatus: app.get(ChangeTriggerStatusUseCase),
    workspaceMappers: new WorkspaceToolsMappers(),
  }) as DotAgentsCapabilityService;
  triggers = capabilities.build(['triggers']).triggers as typeof triggers;
});
afterAll(async () => {
  await app?.close();
});
it('persists, reads back and manages all six UI trigger types through the triggers capability', async () => {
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
    const result = await triggers.create(projectId, { projectId: targetId, ...fixture, isActive: false, name: fixture.type });
    ids.push(result.id);
  }
  const saved = await triggers.list(projectId);
  expect(saved).toHaveLength(6);
  for (const fixture of fixtures) expect(saved.find((trigger: any) => trigger.type === fixture.type)).toMatchObject({ ...fixture, projectId, isActive: false });
  await triggers.update(projectId, { projectId: targetId, id: ids[2], idleDuration: '2h', runOnce: false });
  expect((await triggers.list(projectId)).find((trigger: any) => trigger.id === ids[2])).toMatchObject({ idleDuration: '2h', runOnce: false });
  await triggers.cancel(projectId, { id: ids[1] });
  await expect(triggers.update(targetId, { id: ids[0], name: 'foreign update' })).rejects.toThrow('not found');
  for (const id of ids) await triggers.delete(projectId, { id });
  expect(await triggers.list(projectId)).toEqual([]);
});
