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
  let execFileSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    execFileSpy = spyOn(ExecHelper, 'execFile');
  });

  afterEach(() => {
    execFileSpy.mockRestore();
  });

  it('executes command strings by splitting executable and args', async () => {
    const bashAdapter = new BashAdapter(createMockLogger() as any);
    execFileSpy.mockResolvedValue({ stdout: 'ok', stderr: '', exitCode: 0, signal: null });

    const output = await bashAdapter.runBash('node -e "process.stdout.write(\'ok\')"');

    expect(output).toBe('ok');
    expect(execFileSpy).toHaveBeenCalledWith('node', ['-e', "process.stdout.write('ok')"], expect.objectContaining({ shell: false }));
  });

  it('executes command with explicit args', async () => {
    const bashAdapter = new BashAdapter(createMockLogger() as any);
    execFileSpy.mockResolvedValue({ stdout: 'ok-args', stderr: '', exitCode: 0, signal: null });

    const output = await bashAdapter.runBashWithArgs('node', ['-e', "process.stdout.write('ok-args')"]);

    expect(output).toBe('ok-args');
    expect(execFileSpy).toHaveBeenCalledWith('node', ['-e', "process.stdout.write('ok-args')"], expect.objectContaining({ shell: false }));
  });

  it('throws when command exits with non-zero code', async () => {
    const bashAdapter = new BashAdapter(createMockLogger() as any);
    execFileSpy.mockResolvedValue({ stdout: '', stderr: 'not found', exitCode: 1, signal: null });

    await expect(bashAdapter.runBash('node -v')).rejects.toThrow('Command failed');
  });

  it('does not log raw command payloads or tokens', async () => {
    const logger = createMockLogger();
    const bashAdapter = new BashAdapter(logger as any);
    execFileSpy.mockResolvedValue({ stdout: 'ok', stderr: '', exitCode: 0, signal: null });

    await bashAdapter.runBash('node -e "console.log(process.env.SECRET_TOKEN)"');
    await bashAdapter.runBashWithArgs('node', ['-e', 'console.log("sk-secretsecretsecret")']);

    const infoLogs = (logger.info.mock.calls as unknown[][]).map((call) => String(call[0])).join('\n');
    expect(infoLogs).toContain('executable=node');
    expect(infoLogs).toContain('args=2');
    expect(infoLogs).not.toContain('SECRET_TOKEN');
    expect(infoLogs).not.toContain('sk-secretsecretsecret');
  });

  it('redacts known token shapes from error logs', async () => {
    const logger = createMockLogger();
    const bashAdapter = new BashAdapter(logger as any);
    execFileSpy.mockResolvedValue({ stdout: '', stderr: 'failed ghp_abcdefghijklmnopqrstuvwxyz', exitCode: 1, signal: null });

    await expect(bashAdapter.runBash('node -v')).rejects.toThrow('Command failed: failed <redacted>');

    const errorLogs = (logger.error.mock.calls as unknown[][]).map((call) => String(call[0])).join('\n');
    expect(errorLogs).toContain('<redacted>');
    expect(errorLogs).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz');
  });

  it('does not rethrow raw secrets from command failures', async () => {
    const bashAdapter = new BashAdapter(createMockLogger() as any);
    execFileSpy.mockResolvedValue({ stdout: '', stderr: 'failed with Bearer abcdefghijklmnopqrstuvwxyz', exitCode: 1, signal: null });

    await expect(bashAdapter.runBashWithArgs('node', ['-v'])).rejects.toThrow('Command failed: failed with <redacted>');
  });
});
