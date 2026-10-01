import { describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

const collect = async (stream: ReturnType<SystemOneEngineAdapter['run']>) => {
  const chunks = [];
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { chunks, result: next.value };
};
const chooseLabel = (request: ChoiceRequest, label: string) => {
  const question = Object.keys(request.questions)[0]!;
  const options = request.questions[question]!.criteria;
  const selected = Object.entries(options).find(([, description]) => description === label || description.includes(label))?.[0];
  if (!selected) throw new Error(`Missing action ${label}: ${JSON.stringify(options)}`);
  return { answers: { [question]: { type: 'choice', choice: selected } } };
};
describe('System 1 shared Action Surface integration', () => {
  for (const configured of [false, true])
    it(`navigates a real workspace and executes only the materialized read (${configured ? 'shipped graph' : 'choice loop'})`, async () => {
      const root = await mkdtemp(join(tmpdir(), 'lilka-action-s1-'));
      await mkdir(join(root, 'src'));
      await writeFile(join(root, 'src', 'main.ts'), 'export const answer = 42;');
      const effects: string[] = [];
      const tools: DomainToolSet = {
        file_read: {
          description: 'Read file',
          inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }),
          execute: async (args: { path: string }) => {
            effects.push(args.path);
            return readFile(args.path, 'utf8');
          },
        },
      };
      const labels = ['enter:src', 'read:main.ts'];
      try {
        const { chunks, result } = await collect(
          new SystemOneEngineAdapter().run({
            model: 'jev-latest',
            userMessages: ['Read src/main.ts'],
            defaultResponses: [],
            workspaceRoot: root,
            actionSurfaceConfig: { enabledProviders: ['filesystem'] },
            resolveTools: async () => tools,
            ...(configured ? { graph: createSystemOneGraphPreset() } : {}),
            choice: async (request) => {
              const label = labels.shift();
              if (label) return chooseLabel(request, label);
              const question = Object.keys(request.questions)[0]!;
              const selected = Object.keys(request.questions[question]!.criteria).find((id) => id.startsWith('result:'))!;
              return { answers: { [question]: { type: 'choice', choice: selected } } };
            },
          }),
        );
        expect(effects).toEqual([await realpath(join(root, 'src', 'main.ts'))]);
        expect(result.text).toContain('answer = 42');
        expect(chunks.filter((chunk) => chunk.type === 'tool-call')).toHaveLength(1);
        expect(chunks.some((chunk) => chunk.type === 'action-surface')).toBe(true);
        expect(JSON.stringify(result.providerMetadata)).not.toContain('"phase":"generate"');
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  it('discovers tools progressively and never exposes required generate fields to System 1', async () => {
    const requests: ChoiceRequest[] = [];
    let effects = 0;
    const tools: DomainToolSet = {
      status: {
        description: 'Read service status',
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        execute: () => {
          effects++;
          return 'healthy';
        },
      },
      write: {
        description: 'Write content',
        inputSchema: jsonSchema({ type: 'object', properties: { content: { type: 'string' } }, required: ['content'] }),
        execute: () => {
          throw new Error('Must not execute');
        },
      },
    };
    const labels = ['Discover tools capabilities', 'Read service status'];
    const { result } = await collect(
      new SystemOneEngineAdapter().run({
        model: 'jev-latest',
        userMessages: ['service status'],
        defaultResponses: [],
        graph: createSystemOneGraphPreset(),
        actionSurfaceConfig: { enabledProviders: ['tools'] },
        resolveTools: async () => tools,
        choice: async (request) => {
          requests.push(request);
          const label = labels.shift();
          if (label) return chooseLabel(request, label);
          const question = Object.keys(request.questions)[0]!;
          return {
            answers: { [question]: { type: 'choice', choice: Object.keys(request.questions[question]!.criteria).find((id) => id.startsWith('result:'))! } },
          };
        },
      }),
    );
    expect(Object.keys(requests[0]!.questions.next_action!.criteria)).not.toContain('tools:execute:status');
    expect(Object.keys(requests[1]!.questions.next_action!.criteria)).toContain('tools:execute:status');
    expect(JSON.stringify(requests)).not.toContain('tools:execute:write');
    expect(effects).toBe(1);
    expect(result.text).toContain('healthy');
  });
});

it('System 1 reads a discovered skill and continues to execute a relevant tool', async () => {
  const effects: string[] = [];
  const tools: DomainToolSet = {
    search_skills: {
      inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } } }),
      execute: () => [{ id: 'skill-1', name: 'Operations', description: 'Service status' }],
    },
    read_skill: {
      inputSchema: jsonSchema({ type: 'object', properties: { ref: { type: 'string' }, path: { type: 'string' } }, required: ['ref', 'path'] }),
      execute: () => {
        effects.push('read_skill');
        return 'Use service status as evidence.';
      },
    },
    status: {
      description: 'Read service status',
      inputSchema: jsonSchema({ type: 'object', properties: {} }),
      execute: () => {
        effects.push('status');
        return 'healthy';
      },
    },
  };
  const labels = ['search_skills', 'skill:Operations', 'read:SKILL.md', 'Return to provider discovery', 'Discover tools capabilities', 'Read service status'];
  const { result } = await collect(
    new SystemOneEngineAdapter().run({
      model: 'jev-latest',
      graph: createSystemOneGraphPreset(),
      userMessages: ['Inspect service using Operations skill'],
      defaultResponses: [],
      actionSurfaceConfig: { enabledProviders: ['skills', 'tools'] },
      resolveTools: async () => tools,
      choice: async (request) => {
        const label = labels.shift();
        if (label) return chooseLabel(request, label);
        const question = Object.keys(request.questions)[0]!;
        const ids = Object.keys(request.questions[question]!.criteria).filter((id) => id.startsWith('result:'));
        return { answers: { [question]: { type: 'choice', choice: ids.at(-1)! } } };
      },
    }),
  );
  expect(effects).toEqual(['read_skill', 'status']);
  expect(result.text).toBe('healthy');
});
