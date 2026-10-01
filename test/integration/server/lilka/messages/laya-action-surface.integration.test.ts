import { afterAll, describe, expect, it } from 'bun:test';
import { MockLanguageModelV3 } from 'ai/test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { createLayaHarness, layaAvailable } from './laya-harness';

const harness = createLayaHarness({
  'package.json': JSON.stringify({ name: 'actual-laya-action-surface', dependencies: { '@nestjs/core': '^11.1.6' } }),
  'src/main.ts': 'export const answer = 42;\n',
  'skills/operations/SKILL.md': '# Operations\nUse service status as evidence.\n',
});
afterAll(() => harness.cleanup());
describe.skipIf(!layaAvailable)('real Laya Action Surface choice-only runtime', () => {
  it('discovers package-version capability before executing a fixed tool choice', async () => {
    const run = await harness.runLaya('Which NestJS version does this project use?', {
      tools: ['package_version'],
      actionSurface: { enabledProviders: ['tools'] },
    });
    expect(run.invocations).toEqual([{ toolName: 'package_version', args: {} }]);
    expect(run.result.text).toBe('@nestjs/core ^11.1.6');
    expect(run.result.finishReason).toBe('stop');
    expect(Object.keys(run.requests[0]?.questions.next_action.criteria ?? {})).toEqual(['tools:search', 'blocked']);
    expect(run.requests).toHaveLength(3);
    expect(run.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
  }, 60000);
  it('observes a real directory, enters src, reads main.ts and explicitly selects its result', async () => {
    const run = await harness.runLaya('Read src/main.ts', { tools: ['file_read'], actionSurface: { enabledProviders: ['filesystem'] } });
    expect(run.invocations).toHaveLength(1);
    expect(run.invocations[0]?.toolName).toBe('file_read');
    expect(run.invocations[0]?.args.path).toEndWith('/src/main.ts');
    expect(run.result.text).toContain('export const answer = 42;');
    expect(run.result.finishReason).toBe('stop');
    expect(run.requests).toHaveLength(3);
    expect(run.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
  }, 60000);
  it('discovers a skill, selects it and reads materialized SKILL.md without arbitrary arguments', async () => {
    const run = await harness.runLaya('Read the Operations skill instructions', {
      tools: ['read_skill'],
      actionSurface: { enabledProviders: ['skills'] },
      skills: [{ id: 'operations', name: 'Operations', description: 'Operations skill instructions', files: [{ path: 'SKILL.md' }] }],
      extraTools: {
        read_skill: {
          description: 'Read the Operations skill instructions',
          inputSchema: { type: 'object', properties: { ref: { type: 'string' }, path: { type: 'string' } }, required: ['ref', 'path'] },
          execute: (args) => (args.path === 'SKILL.md' ? '# Operations\nUse service status as evidence.\n' : '{}'),
        },
      },
    });
    expect(run.requests.length).toBeGreaterThanOrEqual(4);
    expect(run.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
    expect(run.invocations).toEqual([{ toolName: 'read_skill', args: { ref: 'operations', path: 'SKILL.md' } }]);
    expect(run.result.text).toContain('Use service status as evidence');
    expect(run.result.finishReason).toBe('stop');
  }, 60000);
});

it.skipIf(!layaAvailable)(
  'real Laya chooses a generative action then System 2 SDK fixture produces declared content',
  async () => {
    const sdkRequests: unknown[] = [];
    const generator = new MockLanguageModelV3({
      doGenerate: async (request) => {
        sdkRequests.push(request);
        return {
          content: [{ type: 'text', text: JSON.stringify({ content: 'Generated release note' }) }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: { inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
          warnings: [],
        };
      },
    });
    const generationRuntime = new AiAdapter(
      {} as never,
      { getModelInstanceAsync: async () => generator } as never,
      {} as never,
      {} as never,
      {} as never,
      new AiStreamMapper(),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const effects: Record<string, unknown>[] = [];
    const run = await harness.runLaya('Create a release note', {
      tools: ['create_release_note'],
      actionSurface: { enabledProviders: ['tools'] },
      generationRuntime,
      generationModel: { id: 'sdk-generator', name: 'sdk-generator', interactionKind: 'generative', provider: { name: 'fixture' } } as never,
      extraTools: {
        create_release_note: {
          description: 'Create a release note',
          inputSchema: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'] },
          execute: (args) => {
            effects.push(args);
            return args.content;
          },
        },
      },
    });
    expect(
      run.responses.some((response) =>
        Object.values(response.answers).some((answer) => (answer as { choice?: string }).choice === 'generate:tool:create_release_note'),
      ),
    ).toBe(true);
    expect(sdkRequests).toHaveLength(1);
    expect(effects).toEqual([{ content: 'Generated release note' }]);
    expect(run.result.text).toBe('Generated release note');
    expect(run.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
  },
  60000,
);
