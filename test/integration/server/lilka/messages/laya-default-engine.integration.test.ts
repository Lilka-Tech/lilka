import { afterAll, describe, expect, it } from 'bun:test';
import { realpath } from 'node:fs/promises';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { createLayaHarness, layaAvailable, type RunOptions } from './laya-harness';

// The original default-engine scenarios: a small workspace with the fixture package tools.
// Skipped when the local Laya model is not answering on its loopback port.
const NEST_VERSION = '^11.1.6';
const harness = createLayaHarness({
  'package.json': JSON.stringify({ name: 'laya-fixture-app', dependencies: { '@nestjs/core': NEST_VERSION } }, null, 2),
  'README.md': '# Laya Fixture App\n\nA NestJS service used by the default engine tests.\n',
  'tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
  'src/main.ts': 'bootstrap();\n',
  'docs/guide.md': '# Guide\n',
});
const workspace = harness.workspace;
afterAll(() => harness.cleanup());

const FIXTURE_TOOLS = ['package_version', 'package_name', 'dir_list', 'file_read', 'shell_print_work_directory'];
const runLaya = (prompt: string, options: RunOptions = {}) =>
  harness.runLaya(prompt, { ...options, tools: options.tools ?? FIXTURE_TOOLS, actionSurface: options.actionSurface ?? { enabledProviders: ['tools'] } });

const multiStep = (): DecisionGraphV1 => {
  const graph = createSystemOneGraphPreset();
  return { ...graph, edges: graph.edges.map((edge) => (edge.port === 'plan:act:success' ? { ...edge, to: 'decision' } : edge)) };
};

const TIMEOUT = 60_000;

describe.skipIf(!layaAvailable)('default System 1 engine with the local Laya model', () => {
  describe('answers from one tool call and delivers its result', () => {
    for (const prompt of ['Qual versão do NestJS está sendo usada?', 'Which NestJS version does this project use?']) {
      it(
        `reads the NestJS version: "${prompt}"`,
        async () => {
          const run = await runLaya(prompt, { tools: ['package_version'] });
          expect(run.invocations).toEqual([{ toolName: 'package_version', args: {} }]);
          expect(run.result.text).toBe(`@nestjs/core ${NEST_VERSION}`);
          expect(run.result.finishReason).toBe('stop');
          expect(run.requests.length).toBeGreaterThanOrEqual(2);
          expect(run.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
        },
        TIMEOUT,
      );
    }

    for (const prompt of ['Liste a pasta atual', 'List the files in the current directory']) {
      it(
        `lists the workspace root: "${prompt}"`,
        async () => {
          const run = await runLaya(prompt, { tools: ['dir_list', 'file_read'], actionSurface: { enabledProviders: ['filesystem'] } });
          expect(run.invocations).toEqual([{ toolName: 'dir_list', args: { path: await realpath(workspace) } }]);
          for (const name of ['README.md', 'package.json', 'src', 'docs']) expect(run.result.text).toContain(name);
          expect(run.result.finishReason).toBe('stop');
        },
        TIMEOUT,
      );
    }

    it(
      'reports the current directory',
      async () => {
        const run = await runLaya('Em qual diretório estamos?', { tools: ['shell_print_work_directory'] });
        expect(run.invocations.map((call) => call.toolName)).toEqual(['shell_print_work_directory']);
        expect(run.result.text).toContain(workspace);
      },
      TIMEOUT,
    );

    it(
      'reads the package name',
      async () => {
        const run = await runLaya('Qual é o nome do pacote?', { tools: ['package_name'] });
        expect(run.invocations.map((call) => call.toolName)).toEqual(['package_name']);
        expect(run.result.text).toBe('laya-fixture-app');
      },
      TIMEOUT,
    );

    for (const [prompt, path, content] of [
      ['Leia o arquivo README.md', 'README.md', '# Laya Fixture App'],
      ['Mostre o conteúdo do package.json', 'package.json', '"name": "laya-fixture-app"'],
      ['Read the tsconfig.json file', 'tsconfig.json', '"strict": true'],
      ['Leia src/main.ts', 'src/main.ts', 'bootstrap();'],
    ] as const) {
      it(
        `reads a file named in the message: "${prompt}"`,
        async () => {
          const run = await runLaya(prompt, { tools: ['file_read'], actionSurface: { enabledProviders: ['filesystem'] } });
          expect(run.invocations).toEqual([{ toolName: 'file_read', args: { path: `${await realpath(workspace)}/${path}` } }]);
          expect(run.result.text).toContain(content);
          expect(run.requests.length).toBeGreaterThanOrEqual(2);
          expect(run.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
        },
        TIMEOUT,
      );
    }
  });

  describe('discovers fixed arguments before choosing an action', () => {
    it(
      'asks for the directory together with the action and uses the chosen value',
      async () => {
        const run = await runLaya('Liste a pasta src/', { tools: ['dir_list', 'file_read'], actionSurface: { enabledProviders: ['filesystem'] } });
        expect(run.requests.every((request) => Object.keys(request.questions).join() === 'next_action')).toBe(true);
        expect(run.invocations).toEqual([{ toolName: 'dir_list', args: { path: `${await realpath(workspace)}/src` } }]);
        expect(run.result.text).toContain('main.ts');
        expect(run.requests.length).toBeGreaterThanOrEqual(3);
      },
      TIMEOUT,
    );

    it(
      'names the resolved argument in the action candidate',
      async () => {
        const run = await runLaya('Leia o arquivo README.md', { tools: ['file_read'], actionSurface: { enabledProviders: ['filesystem'] } });
        expect(
          run.requests
            .flatMap((request) => Object.values(request.questions.next_action.criteria as Record<string, string>))
            .some((value) => value.includes('README.md')),
        ).toBe(true);
        expect(run.requests.every((request) => Object.keys(request.questions).join() === 'next_action')).toBe(true);
      },
      TIMEOUT,
    );
  });

  describe('ends coherently without a tool', () => {
    it(
      'delivers a ready-made answer when it is the only fit',
      async () => {
        const run = await runLaya('Preciso de ajuda', {
          tools: [],
          defaultResponses: [{ id: 'need-details', label: 'Need details', text: 'Preciso de mais detalhes.' }],
        });
        expect(run.invocations).toEqual([]);
        expect(run.result.text).toBe('Preciso de mais detalhes.');
      },
      TIMEOUT,
    );

    it(
      'prefers the ready-made answer for a vague request even with tools available',
      async () => {
        const run = await runLaya('Preciso de ajuda', { defaultResponses: [{ id: 'need-details', label: 'Need details', text: 'Preciso de mais detalhes.' }] });
        expect(run.invocations).toEqual([]);
        expect(run.result.text).toBe('Preciso de mais detalhes.');
      },
      TIMEOUT,
    );

    it(
      'blocks when nothing can serve the request',
      async () => {
        const run = await runLaya('Reserve um voo para Paris', { tools: [] });
        expect(run.invocations).toEqual([]);
        expect(run.result.finishReason).toBe('blocked');
        expect(run.result.text.length).toBeGreaterThan(0);
      },
      TIMEOUT,
    );

    it(
      'stops with the error instead of repeating a failed call',
      async () => {
        const run = await runLaya('Leia o arquivo missing.md', { tools: ['file_read'], actionSurface: { enabledProviders: ['filesystem'] } });
        expect(run.invocations.every((call) => !JSON.stringify(call.args).includes('missing.md'))).toBe(true);
        expect(['blocked', 'step_limit']).toContain(run.result.finishReason);
      },
      TIMEOUT,
    );
  });

  describe('multi-step mode (ask the Engine again after a tool)', () => {
    it(
      'stays bounded and delivers a real result',
      async () => {
        const run = await runLaya('Qual versão do NestJS está sendo usada?', { graph: multiStep(), tools: ['package_version'] });
        expect(run.invocations[0]).toEqual({ toolName: 'package_version', args: {} });
        expect(run.invocations.length).toBeLessThanOrEqual(3);
        expect(run.result.finishReason).toBe('stop');
        expect(run.result.text.length).toBeGreaterThan(0);
      },
      TIMEOUT,
    );

    it(
      'never re-runs a satisfied tool',
      async () => {
        const run = await runLaya('List the current directory', {
          graph: multiStep(),
          tools: ['dir_list', 'file_read'],
          actionSurface: { enabledProviders: ['filesystem'] },
        });
        const names = run.invocations.map((call) => call.toolName);
        expect(new Set(names).size).toBe(names.length);
        expect(run.result.finishReason).toBe('stop');
      },
      TIMEOUT,
    );
  });

  it(
    'rejects legacy score and Sim/Não before asking the real checkpoint',
    async () => {
      const graph = createSystemOneGraphPreset();
      const decision = graph.nodes.find((node) => node.kind === 'decision');
      if (decision?.kind !== 'decision') throw new Error('decision missing');
      decision.questions.push(
        { id: 'needs_tool', kind: 'noul', prompt: 'Does answering the request require running a tool?', threshold: 0.5 },
        {
          id: 'clarity',
          kind: 'score',
          prompt: 'How clear is the request?',
          legend: [
            { id: 'low', label: 'Unclear', value: 0 },
            { id: 'high', label: 'Clear', value: 1 },
          ],
          ranges: [{ id: 'any', minimum: 0, maximum: 1 }],
        },
      );
      await expect(runLaya('Qual versão do NestJS está sendo usada?', { graph })).rejects.toThrow('ACTION_DECISION_CHOICE_REQUIRED');
    },
    TIMEOUT,
  );
});
