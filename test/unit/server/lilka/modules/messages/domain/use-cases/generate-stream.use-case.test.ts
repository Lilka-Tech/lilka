import { describe, expect, it } from 'bun:test';
import { MessageValidationService } from '@/server/lilka/messages/domain/services/message.validation';
import { PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { GenerateStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-stream.use-case';
import { collectGeneratorResult } from '../../../../../../../utils/collect-generator-result';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
}

describe('GenerateStreamUseCase', () => {
  it('builds model context without duplicating the current user prompt', async () => {
    const callOrder: string[] = [];

    const history = [{ role: 'assistant', content: 'previous answer' }];

    let capturedParsedPrompt: any = null;
    let capturedHistory: any[] = [];

    const logger = createLogger();

    const useCase = new GenerateStreamUseCase(
      {
        parse: () => [{ type: 'text', text: 'new prompt' }],
      } as any,
      {
        generateStream: async function* (data: any) {
          capturedParsedPrompt = data.parsedPrompt;
          capturedHistory = data.history;
          yield { type: 'text-delta', textDelta: '' } as any;
          return 'assistant output';
        },
      } as any,
      {
        getOrCreateDefault: async () => [{ defaultTemperature: 0 }, null],
      } as any,
      {
        findHistoryByTaskId: async () => {
          callOrder.push('findHistoryByTaskId');
          return history as any;
        },
      } as any,
      {
        queryAgentById: async () => [{ id: 'agent-1', model: { name: 'test-model' } }, null],
      } as any,
      {
        findById: async () => [{ id: 'task-1', commandId: null }, null],
      } as any,
      {
        persistUserMessage: async () => {},
        persistAssistantMessage: async () => {},
      } as any,
      new MessageValidationService(),
      {
        resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }),
        withAgentSkillDescriptions: (agent: any) => agent,
      } as any,
      { getSignal: () => undefined } as any,
      logger,
    );

    const { result } = await collectGeneratorResult(
      useCase.execute({
        taskId: 'task-1',
        userPrompt: 'new prompt',
        agentId: 'agent-1',
      }),
    );

    expect(result).toBe('assistant output');
    expect(capturedParsedPrompt).toEqual([{ type: 'text', text: 'new prompt' }]);
    expect(capturedHistory).toEqual(history);
    expect(callOrder[0]).toBe('findHistoryByTaskId');
  });

  it('sends slash commands, explicit SKILL.md, agent skill descriptions and file mentions to the LLM payload', async () => {
    const logger = createLogger();
    const resolver = new PromptDirectiveResolverService(
      logger,
      {
        queryCommandById: async () => [null, null],
        queryCommands: async () => [
          [
            {
              id: 'cmd-1',
              name: 'Summarize',
              description: 'Summarizes user input',
              inputTemplate: 'Summarize this:\n{{input}}',
              agentId: 'agent-1',
            },
          ],
          null,
        ],
      } as any,
      {
        querySkills: async () => [
          [
            {
              id: 'skill-explicit',
              name: 'Deep Review',
              description: 'Runs a deep review',
              files: [{ id: 'file-1', path: 'SKILL.md', content: '# Deep Review\nFull SKILL.md instructions' }],
            },
          ],
          null,
        ],
      } as any,
      {
        readText: async (path: string) => [path.includes('My File') ? 'quoted path content' : 'export const marked = true;', null],
      } as any,
    );

    let captured: any = null;
    const useCase = new GenerateStreamUseCase(
      {
        parse: (prompt: string) => [{ type: 'text', text: prompt }],
      } as any,
      {
        generateStream: async function* (data: any) {
          captured = data;
          yield { type: 'text-delta', textDelta: 'ok' } as any;
          return 'ok';
        },
      } as any,
      {
        getOrCreateDefault: async () => [{ defaultTemperature: 0 }, null],
      } as any,
      {
        findHistoryByTaskId: async () => [],
      } as any,
      {
        queryAgentById: async () => [
          {
            id: 'agent-1',
            name: 'Agent',
            systemPrompt: 'Base system prompt',
            model: { name: 'test-model' },
            skills: [{ id: 'skill-agent', name: 'Agent Skill', description: 'Description only for the agent skill' }],
          },
          null,
        ],
      } as any,
      {
        findById: async () => [{ id: 'task-1', commandId: null }, null],
      } as any,
      {
        persistUserMessage: async () => {},
        persistAssistantMessage: async () => {},
      } as any,
      new MessageValidationService(),
      resolver,
      { getSignal: () => undefined } as any,
      logger,
    );

    const { result } = await collectGeneratorResult(
      useCase.execute({
        taskId: 'task-1',
        userPrompt: '/Summarize //Deep Review @./src/example.ts @"./src/My File.ts" keep this concise',
        agentId: 'agent-1',
      }),
    );

    expect(result).toBe('ok');
    expect(captured.parsedPrompt).toContainEqual({ type: 'text', text: 'Summarize this:\nkeep this concise' });
    expect(captured.parsedPrompt).toContainEqual({
      type: 'file',
      mediaType: 'text/markdown',
      url: 'skill://skill-explicit/SKILL.md',
      name: 'Deep Review/SKILL.md',
      textPreview: '# Deep Review\nFull SKILL.md instructions',
    });
    expect(captured.parsedPrompt).toContainEqual({
      type: 'file',
      mediaType: 'application/typescript',
      url: 'file://./src/example.ts',
      name: 'example.ts',
      textPreview: 'export const marked = true;',
    });
    expect(captured.parsedPrompt).toContainEqual({
      type: 'file',
      mediaType: 'application/typescript',
      url: 'file://./src/My File.ts',
      name: 'My File.ts',
      textPreview: 'quoted path content',
    });
    expect(captured.agent.systemPrompt).toContain('Agent Skill: Description only for the agent skill');
    expect(captured.agent.systemPrompt).not.toContain('Full SKILL.md instructions');
  });

  it('throws when task is not found', async () => {
    const logger = createLogger();
    const useCase = new GenerateStreamUseCase(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findById: async () => [null, new Error('not found')] } as any,
      {
        persistUserMessage: async () => {},
        persistAssistantMessage: async () => {},
      } as any,
      new MessageValidationService(),
      {} as any,
      { getSignal: () => undefined } as any,
      logger,
    );

    const generator = useCase.execute({
      taskId: 'missing',
      userPrompt: 'p',
      agentId: 'a',
    });

    expect(async () => {
      await generator.next();
    }).toThrow('Task missing not found');
  });
});
