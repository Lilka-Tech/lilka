import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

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
  let execFileSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    execFileSpy = spyOn(ExecHelper, 'execFile');
  });

  afterEach(() => {
    execFileSpy.mockRestore();
  });

  it('executes command strings by splitting executable and args', async () => {
    execFileSpy.mockResolvedValue({ stdout: 'ok', stderr: '', exitCode: 0, signal: null });

    const output = await bashAdapter.runBash('node -e "process.stdout.write(\'ok\')"');

    expect(output).toBe('ok');
    expect(execFileSpy).toHaveBeenCalledWith('node', ['-e', "process.stdout.write('ok')"], expect.objectContaining({ shell: false }));
  });

  it('executes command with explicit args', async () => {
    execFileSpy.mockResolvedValue({ stdout: 'ok-args', stderr: '', exitCode: 0, signal: null });

    const output = await bashAdapter.runBashWithArgs('node', ['-e', "process.stdout.write('ok-args')"]);

    expect(output).toBe('ok-args');
    expect(execFileSpy).toHaveBeenCalledWith('node', ['-e', "process.stdout.write('ok-args')"], expect.objectContaining({ shell: false }));
  });

  it('throws when command exits with non-zero code', async () => {
    execFileSpy.mockResolvedValue({ stdout: '', stderr: 'not found', exitCode: 1, signal: null });

    await expect(bashAdapter.runBash('node -v')).rejects.toThrow('Command failed');
  });
});
