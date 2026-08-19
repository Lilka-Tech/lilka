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
  it('creates a file-watch trigger with default type', async () => {
    const { registeredTools, createTriggerUseCase } = createTriggerTools();

    const result = await registeredTools.get('create_trigger').execute({
      folderPath: '/watch/inbox',
      agencyId: AGENCY_ID,
    });

    expect(createTriggerUseCase.execute).toHaveBeenCalledWith({
      type: TriggerType.FILE_WATCH,
      folderPath: '/watch/inbox',
      agencyId: AGENCY_ID,
      isActive: true,
      watchForAdditions: true,
      watchForModifications: false,
      filePattern: undefined,
    });
    expect(result).toMatchObject({ success: true, entity: 'trigger', action: 'created', id: TRIGGER_ID });
  });

  it('creates a cron trigger with agentId', async () => {
    const { registeredTools, createTriggerUseCase } = createTriggerTools();

    await registeredTools.get('create_trigger').execute({
      type: 'cron',
      cronExpression: '0 9 * * *',
      agentId: AGENT_ID,
      name: 'Morning check',
      timezone: 'America/New_York',
    });

    expect(createTriggerUseCase.execute).toHaveBeenCalledWith({
      type: TriggerType.CRON,
      name: 'Morning check',
      cronExpression: '0 9 * * *',
      timezone: 'America/New_York',
      agencyId: undefined,
      agentId: AGENT_ID,
      isActive: true,
    });
  });

  it('creates a cron trigger with agencyId', async () => {
    const { registeredTools, createTriggerUseCase } = createTriggerTools();

    await registeredTools.get('create_trigger').execute({
      type: 'cron',
      cronExpression: '*/15 * * * *',
      agencyId: AGENCY_ID,
    });

    expect(createTriggerUseCase.execute).toHaveBeenCalledWith({
      type: TriggerType.CRON,
      name: undefined,
      cronExpression: '*/15 * * * *',
      timezone: undefined,
      agencyId: AGENCY_ID,
      agentId: undefined,
      isActive: true,
    });
  });

  it('rejects invalid cron expression on create', async () => {
    const { registeredTools, createTriggerUseCase } = createTriggerTools();

    await expect(
      registeredTools.get('create_trigger').execute({
        type: 'cron',
        cronExpression: 'not-a-cron',
        agentId: AGENT_ID,
      }),
    ).rejects.toThrow('Invalid cron expression');

    expect(createTriggerUseCase.execute).not.toHaveBeenCalled();
  });

  it('requires agentId or agencyId for cron triggers', async () => {
    const { registeredTools, createTriggerUseCase } = createTriggerTools();

    await expect(
      registeredTools.get('create_trigger').execute({
        type: 'cron',
        cronExpression: '0 * * * *',
      }),
    ).rejects.toThrow('Cron triggers require agentId or agencyId');

    expect(createTriggerUseCase.execute).not.toHaveBeenCalled();
  });

  it('updates cron trigger fields', async () => {
    const { registeredTools, updateTriggerUseCase } = createTriggerTools();

    await registeredTools.get('update_trigger').execute({
      id: TRIGGER_ID,
      type: 'cron',
      cronExpression: '0 0 * * *',
      timezone: 'UTC',
      agentId: AGENT_ID,
      name: 'Midnight run',
    });

    expect(updateTriggerUseCase.execute).toHaveBeenCalledWith({
      id: TRIGGER_ID,
      type: TriggerType.CRON,
      name: 'Midnight run',
      folderPath: undefined,
      agencyId: undefined,
      agentId: AGENT_ID,
      isActive: undefined,
      watchForAdditions: undefined,
      watchForModifications: undefined,
      filePattern: undefined,
      cronExpression: '0 0 * * *',
      timezone: 'UTC',
    });
  });

  it('lists triggers with agentId in summaries', async () => {
    const { registeredTools, queryTriggersUseCase, workspaceMappers } = createTriggerTools();

    const result = await registeredTools.get('list_triggers').execute({});

    expect(queryTriggersUseCase.execute).toHaveBeenCalled();
    expect(workspaceMappers.mapTriggerSummary).toHaveBeenCalled();
    expect(result[0]).toMatchObject({
      id: TRIGGER_ID,
      type: TriggerType.CRON,
      agentId: AGENT_ID,
      cronExpression: '0 9 * * *',
    });
  });

  it('cancels a trigger by deactivating it', async () => {
    const { registeredTools, changeTriggerStatusUseCase } = createTriggerTools();

    const result = await registeredTools.get('cancel_trigger').execute({ id: TRIGGER_ID, projectId: PROJECT_ID });

    expect(changeTriggerStatusUseCase.execute).toHaveBeenCalledWith(PROJECT_ID, TRIGGER_ID, false);
    expect(result).toMatchObject({ success: true, entity: 'trigger', action: 'cancelled', id: TRIGGER_ID });
  });
});
