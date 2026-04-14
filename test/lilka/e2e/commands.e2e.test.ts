import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { CommandService } from '@/server/lilka/commands/domain/services/command.service';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let service: CommandService;
let agentId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([
    e2eModules.commands,
    e2eModules.agents,
    e2eModules.providers,
    e2eModules.models,
    e2eModules.tools,
  ]));
  service = app.get(CommandService);
  const createAgentUseCase = app.get(CreateAgentUseCase);
  const agent = await createAgentUseCase.execute({
    name: 'CmdAgent',
    description: 'd',
    systemPrompt: 's',
  });
  agentId = agent.id;
});

afterAll(async () => {
  await app.close();
});

describe('Commands E2E', () => {
  it('creates, queries, and deletes a command', async () => {
    const cmd = await service.createCommand({ name: 'E2ECmd', description: 'test', agentId });
    expect(cmd.id).toBeDefined();

    const found = await service.queryCommandById(cmd.id);
    expect(found).not.toBeNull();

    await service.deleteCommand(cmd.id);
    const afterDelete = await service.queryCommandById(cmd.id);
    expect(afterDelete).toBeNull();
  });
});
