import { describe, expect, it, mock } from 'bun:test';
import { TriggerTools } from '@/server/lilka/tools/outbound/tools/lilka/trigger.tools';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const AGENCY_ID = '550e8400-e29b-41d4-a716-446655440001';
const AGENT_ID = '550e8400-e29b-41d4-a716-446655440002';
const TRIGGER_ID = '550e8400-e29b-41d4-a716-446655440003';
const PROJECT_ID = '550e8400-e29b-41d4-a716-446655440004';

function createTriggerTools() {
  const registeredTools = new Map<string, any>();
  const registry = {
    register: mock((name: string, definition: any) => registeredTools.set(name, definition)),
  };
  const queryTriggersUseCase = {
    execute: mock(async () => [
      {
        id: TRIGGER_ID,
        projectId: PROJECT_ID,
        type: TriggerType.CRON,
        name: 'Daily run',
        agencyId: null,
        agentId: AGENT_ID,
        cronExpression: '0 9 * * *',
        timezone: 'UTC',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
        filePattern: null,
        folderPath: null,
      },
    ]),
  };
  const createTriggerUseCase = {
    execute: mock(async (data: any) => ({ id: TRIGGER_ID, ...data })),
  };
  const updateTriggerUseCase = {
    execute: mock(async (data: any) => ({ id: data.id, ...data })),
  };
  const deleteTriggerUseCase = {
    execute: mock(async () => undefined),
  };
  const changeTriggerStatusUseCase = {
    execute: mock(async () => undefined),
  };
  const workspaceMappers = {
    mapTriggerSummary: mock((trigger: any) => ({
      id: trigger.id,
      type: trigger.type,
      name: trigger.name ?? null,
      folderPath: trigger.folderPath ?? null,
      agencyId: trigger.agencyId ?? null,
      agentId: trigger.agentId ?? null,
      isActive: trigger.isActive,
      watchForAdditions: trigger.watchForAdditions,
      watchForModifications: trigger.watchForModifications,
      filePattern: trigger.filePattern ?? null,
      cronExpression: trigger.cronExpression ?? null,
      timezone: trigger.timezone ?? null,
    })),
  };

  const tools = new TriggerTools(
    registry as any,
    queryTriggersUseCase as any,
    createTriggerUseCase as any,
    updateTriggerUseCase as any,
    deleteTriggerUseCase as any,
    changeTriggerStatusUseCase as any,
    workspaceMappers as any,
  );

  tools.registerAll();

  return { registeredTools, queryTriggersUseCase, createTriggerUseCase, updateTriggerUseCase, changeTriggerStatusUseCase, workspaceMappers };
}

describe('TriggerTools', () => {
  const scope = { __activeProjectId: PROJECT_ID, projectId: 'foreign-project' };
  for (const data of [
    { type: 'file-watch', folderPath: '/watch/inbox', agencyId: AGENCY_ID, filePattern: '\\.md$' },
    {
      type: 'cron',
      cronExpression: '0 9 * * *',
      agentId: AGENT_ID,
      timezone: 'America/Sao_Paulo',
      runOnce: true,
      conversationId: TRIGGER_ID,
      resumePrompt: 'Continue',
    },
    { type: 'idle', idleDuration: '30m', agencyId: AGENCY_ID, runOnce: true },
    { type: 'agency-task-complete', sourceAgencyId: TRIGGER_ID, agencyId: AGENCY_ID },
    { type: 'recording-complete', agentId: AGENT_ID },
    { type: 'agent-response-complete', agencyId: AGENCY_ID },
  ]) {
    it(`creates ${data.type} using native fields and injected scope`, async () => {
      const { registeredTools, createTriggerUseCase } = createTriggerTools();
      const result = await registeredTools.get('create_trigger').execute({ ...data, ...scope });
      expect(createTriggerUseCase.execute).toHaveBeenCalledWith(expect.objectContaining({ ...data, projectId: PROJECT_ID }));
      expect(JSON.stringify(createTriggerUseCase.execute.mock.calls)).not.toContain('foreign-project');
      expect(result).toMatchObject({ success: true, id: TRIGGER_ID });
    });
  }
  it('rejects unknown types, invalid cron, regex, duration and missing targets before persistence', async () => {
    const { registeredTools, createTriggerUseCase } = createTriggerTools();
    for (const data of [
      { type: 'unknown' },
      { type: 'cron', cronExpression: 'not-a-cron', agentId: AGENT_ID },
      { type: 'cron', cronExpression: '0 * * * *' },
      { type: 'idle', idleDuration: 'soon', agencyId: AGENCY_ID },
      { type: 'file-watch', folderPath: '/watch', agencyId: AGENCY_ID, filePattern: '[' },
      { type: 'agency-task-complete', agencyId: AGENCY_ID },
    ])
      await expect(registeredTools.get('create_trigger').execute({ ...data, ...scope })).rejects.toThrow();
    expect(createTriggerUseCase.execute).not.toHaveBeenCalled();
  });
  it('never accepts a model projectId without runtime scope across all operations', async () => {
    const { registeredTools } = createTriggerTools();
    for (const name of ['list_triggers', 'create_trigger', 'update_trigger', 'delete_trigger', 'cancel_trigger']) {
      await expect(registeredTools.get(name).execute({ projectId: PROJECT_ID, id: TRIGGER_ID })).rejects.toThrow();
    }
  });
  it('updates type-specific fields and supports native nullable clearing', async () => {
    const { registeredTools, updateTriggerUseCase } = createTriggerTools();
    await registeredTools
      .get('update_trigger')
      .execute({ ...scope, id: TRIGGER_ID, idleDuration: '2h', sourceAgencyId: AGENCY_ID, conversationId: null, resumePrompt: null, runOnce: true });
    expect(updateTriggerUseCase.execute).toHaveBeenCalledWith({
      projectId: PROJECT_ID,
      id: TRIGGER_ID,
      idleDuration: '2h',
      sourceAgencyId: AGENCY_ID,
      conversationId: null,
      resumePrompt: null,
      runOnce: true,
    });
  });
  it('lists complete configuration and cancels within active project', async () => {
    const { registeredTools, queryTriggersUseCase, changeTriggerStatusUseCase } = createTriggerTools();
    const result = await registeredTools.get('list_triggers').execute(scope);
    expect(queryTriggersUseCase.execute).toHaveBeenCalledWith(PROJECT_ID);
    expect(result[0]).toMatchObject({ projectId: PROJECT_ID, agentId: AGENT_ID, resumePrompt: null, sourceAgencyId: null });
    await registeredTools.get('cancel_trigger').execute({ ...scope, id: TRIGGER_ID });
    expect(changeTriggerStatusUseCase.execute).toHaveBeenCalledWith(PROJECT_ID, TRIGGER_ID, false);
  });
});
