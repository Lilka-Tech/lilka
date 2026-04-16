import { describe, expect, it, mock } from 'bun:test';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';

const createMockLogger = () => ({
  setContext: mock(() => {}),
  info: mock(() => {}),
  log: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
  trace: mock(() => {}),
});

describe('bash.util', () => {
  const bashAdapter = new BashAdapter(createMockLogger() as any);

  it('executes command strings by splitting executable and args', async () => {
    const output = await bashAdapter.runBash('node -e "process.stdout.write(\'ok\')"');

    expect(output).toBe('ok');
  });

  it('executes command with explicit args', async () => {
    const output = await bashAdapter.runBashWithArgs('node', ['-e', "process.stdout.write('ok-args')"]);

    expect(output).toBe('ok-args');
  });
});
