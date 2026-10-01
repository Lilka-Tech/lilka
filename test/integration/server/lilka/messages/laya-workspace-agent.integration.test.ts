import { afterAll, describe, expect, it } from 'bun:test';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { createLayaHarness, layaAvailable } from './laya-harness';

// The default System 1 engine as a general workspace agent: only the real Lilka tools (no
// fixture shortcuts like `package_version`), real requests, outcome-based assertions. Any
// suitable tool may be used; the delivered text must contain the answer. Skipped without Laya.
const harness = createLayaHarness({
  'package.json': JSON.stringify(
    {
      name: 'orders-api',
      version: '1.4.0',
      scripts: { build: 'nest build', test: 'bun test', start: 'node dist/main.js' },
      dependencies: { '@nestjs/core': '^11.1.6', '@nestjs/common': '^11.1.6' },
    },
    null,
    2,
  ),
  'README.md': '# Orders API\n\nNestJS service that manages customer orders.\nRun `bun install` then `bun run start`.\n',
  'tsconfig.json': '{ "compilerOptions": { "strict": true, "target": "ES2022" } }\n',
  'src/main.ts':
    "import { NestFactory } from '@nestjs/core';\nimport { AppModule } from './app.module';\n\nasync function bootstrap() {\n  const app = await NestFactory.create(AppModule);\n  await app.listen(3000);\n}\nbootstrap();\n",
  'src/app.module.ts':
    "import { Module } from '@nestjs/common';\nimport { UsersService } from './users/users.service';\n\n@Module({ providers: [UsersService] })\nexport class AppModule {}\n",
  'src/users/users.service.ts': "export class UsersService {\n  findAll() {\n    return ['ana', 'bruno'];\n  }\n}\n",
  'docs/guide.md': '# Deployment Guide\n\nDeploy with `bun run build`.\n',
  'docs/api.md': '# API\n\nGET /orders lists every order.\n',
});
afterAll(() => harness.cleanup());

const TIMEOUT = 60_000;
const GENERIC_TOOLS = harness.toolNames.filter((name) => !name.startsWith('package_'));
const run = (prompt: string) => harness.runLaya(prompt, { tools: GENERIC_TOOLS, actionSurface: { enabledProviders: ['filesystem'] } });

type Case = { prompt: string; contains: Array<string | RegExp>; excludes?: string[]; unavailableTool?: string };

function expectAnswer(result: Awaited<ReturnType<typeof run>>, expected: Case) {
  const summary = `${expected.prompt} → ${JSON.stringify(result.invocations)} → ${result.result.finishReason}: ${result.result.text.slice(0, 300)}`;
  expect(result.result.finishReason, summary).toBe('stop');
  expect(result.invocations.length, summary).toBeGreaterThan(0);
  expect(result.invocations.length, summary).toBeLessThanOrEqual(3);
  for (const needle of expected.contains) {
    if (typeof needle === 'string') expect(result.result.text, summary).toContain(needle);
    else expect(result.result.text, summary).toMatch(needle);
  }
  for (const needle of expected.excludes ?? []) expect(result.result.text, summary).not.toContain(needle);
}

const cases: Record<string, Case[]> = {
  'lists folders': [
    { prompt: 'Liste a pasta atual', contains: ['package.json', 'src', 'docs'] },
    { prompt: 'Liste a pasta src', contains: ['main.ts', 'app.module.ts', 'users'] },
    { prompt: 'Liste a pasta docs', contains: ['guide.md', 'api.md'] },
    { prompt: 'O que tem dentro de src/users?', contains: ['users.service.ts'] },
  ],
  'reads files': [
    { prompt: 'Qual a versão do package.json?', contains: ['"version": "1.4.0"'] },
    { prompt: 'Quais scripts o projeto tem?', contains: ['"build": "nest build"'] },
    { prompt: 'Show me the project README', contains: ['# Orders API'] },
    { prompt: 'Leia o guide.md', contains: ['# Deployment Guide'] },
    { prompt: 'Leia o arquivo app.module.ts', contains: ['export class AppModule'] },
    { prompt: 'Mostre as 2 primeiras linhas do README.md', contains: ['# Orders API'], excludes: ['manages customer orders'], unavailableTool: 'shell_head' },
  ],
  'finds files': [
    { prompt: 'Encontre os arquivos markdown do projeto', contains: ['README.md', 'guide.md', 'api.md'], unavailableTool: 'shell_find' },
    { prompt: 'Onde está o arquivo users.service.ts?', contains: ['src/users/users.service.ts'] },
  ],
  'searches content': [
    { prompt: 'Procure onde NestFactory é usado', contains: ['main.ts'], unavailableTool: 'grep_search' },
    { prompt: 'Em quais arquivos aparece UsersService?', contains: ['app.module.ts', 'users.service.ts'], unavailableTool: 'grep_search' },
    { prompt: 'Which files mention bootstrap?', contains: ['main.ts'], unavailableTool: 'grep_search' },
  ],
  'inspects files': [
    { prompt: 'Quantas linhas tem o README.md?', contains: [/\b[45]\b/] },
    { prompt: 'Qual o tamanho do tsconfig.json?', contains: [String(statSync(join(harness.workspace, 'tsconfig.json')).size)] },
    { prompt: 'Em qual diretório estamos?', contains: [harness.workspace] },
  ],
};

describe.skipIf(!layaAvailable)('System 1 workspace agent with the local Laya model (real tools only)', () => {
  for (const [group, groupCases] of Object.entries(cases)) {
    describe(group, () => {
      for (const expected of groupCases) {
        it(
          expected.unavailableTool ? `${expected.prompt} requires a configured generation executor` : expected.prompt,
          async () => {
            if (expected.unavailableTool) {
              const result = await harness.runLaya(expected.prompt, { tools: [expected.unavailableTool], actionSurface: { enabledProviders: ['tools'] } });
              expect(result.invocations).toEqual([]);
              expect(result.result.finishReason).toBe('blocked');
              expect(result.requests.every((request) => Object.values(request.questions).every((question) => question.type === 'choice'))).toBe(true);
            } else expectAnswer(await run(expected.prompt), expected);
          },
          TIMEOUT,
        );
      }
    });
  }
});
