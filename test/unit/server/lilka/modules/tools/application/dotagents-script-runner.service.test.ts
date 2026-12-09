import { expect, it } from 'bun:test';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';

const runner = new DotAgentsScriptRunnerService();

it('executes a TypeScript entrypoint with input and returns its JSON result', async () => {
  const result = await runner.execute({
    files: {
      'greet.ts': "export default async function execute(input: { name: string }) { return { greeting: 'hi ' + input.name }; }",
    },
    entrypoint: 'greet.ts',
    args: { name: 'Lilka' },
  });
  expect(result).toEqual({ greeting: 'hi Lilka' });
});

it('supports helper modules and the execute export, and passes context', async () => {
  const result = await runner.execute({
    files: {
      'helper.ts': 'export const double = (value: number) => value * 2;',
      'math.ts':
        "import { double } from './helper';\nexport const execute = async (input: { value: number }, context: { projectId: string }) => ({ value: double(input.value), projectId: context.projectId });",
    },
    entrypoint: 'math.ts',
    args: { value: 21 },
    context: { projectId: 'project-a' },
  });
  expect(result).toEqual({ value: 42, projectId: 'project-a' });
});

it('passes only explicitly declared environment variables to the script', async () => {
  process.env.DOTAGENTS_TEST_VALUE = 'visible';
  try {
    const declared = await runner.execute({
      files: { 'env.ts': 'export default async () => process.env.DOTAGENTS_TEST_VALUE ?? null;' },
      entrypoint: 'env.ts',
      args: {},
      env: ['DOTAGENTS_TEST_VALUE'],
    });
    expect(declared).toBe('visible');
    const hidden = await runner.execute({
      files: { 'hidden.ts': 'export default async () => process.env.DOTAGENTS_TEST_VALUE ?? null;' },
      entrypoint: 'hidden.ts',
      args: {},
    });
    expect(hidden).toBeNull();
  } finally {
    delete process.env.DOTAGENTS_TEST_VALUE;
  }
});

it('fails when the entrypoint is missing or the script throws', async () => {
  await expect(runner.execute({ files: {}, entrypoint: 'nope.ts', args: {} })).rejects.toThrow('Script entrypoint not found');
  await expect(
    runner.execute({ files: { 'boom.ts': "export default async () => { throw new Error('boom'); };" }, entrypoint: 'boom.ts', args: {} }),
  ).rejects.toThrow(/boom/);
});
