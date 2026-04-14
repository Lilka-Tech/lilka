import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { CommandService } from '@/server/lilka/commands/domain/services/command.service';
import { createTestApp, modules } from '../setup';

let app: any;
let service: CommandService;
let agentId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([
    modules.commands,
    modules.agents,
    modules.providers,
    modules.models,
    modules.tools,
  ]));
  service = app.get(CommandService);

  const createAgentUseCase = app.get(CreateAgentUseCase);
  const agent = await createAgentUseCase.execute({
    name: 'CmdAgent',
    description: 'Agent for commands',
    systemPrompt: 'You help',
  });
  agentId = agent.id;
});

afterAll(async () => {
  await app.close();
});

describe('CommandService integration', () => {
  let commandId: string;

  it('creates a command', async () => {
    const cmd = await service.createCommand({
      name: 'TestCommand',
      description: 'A test command',
      agentId,
    });
    expect(cmd.id).toBeDefined();
    expect(cmd.name).toBe('TestCommand');
    commandId = cmd.id;
  });

  it('queries commands with agent relation', async () => {
    const cmds = await service.queryCommands();
    expect(cmds.length).toBeGreaterThanOrEqual(1);
    expect(cmds[0].agent).toBeDefined();
  });

  it('queries command by id', async () => {
    const found = await service.queryCommandById(commandId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('TestCommand');
  });

  it('queries commands by agent', async () => {
    const cmds = await service.queryCommandsByAgent(agentId);
    expect(cmds.length).toBeGreaterThanOrEqual(1);
  });

  it('updates a command', async () => {
    const updated = await service.updateCommand({ id: commandId, name: 'UpdatedCommand' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('UpdatedCommand');
  });

  it('deletes a command', async () => {
    await service.deleteCommand(commandId);
    const found = await service.queryCommandById(commandId);
    expect(found).toBeNull();
  });
});
