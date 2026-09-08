import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

describe('ExecHelper output completion', () => {
  it('drains real process output and retains exit status', async () => {
    const result = await ExecHelper.execFile(
      process.execPath,
      ['-e', "process.stdout.write('x'.repeat(200000)); process.stderr.write('last diagnostic'); process.exitCode=7"],
      { timeout: 5000 },
    );
    expect(result.stdout).toBe('x'.repeat(200000));
    expect(result.stderr).toBe('last diagnostic');
    expect(result.exitCode).toBe(7);
  });

  it('still bounds runaway output, timeout and cancellation', async () => {
    await expect(
      ExecHelper.execFile(process.execPath, ['-e', "setInterval(()=>process.stdout.write('x'.repeat(2000)),1)"], { maxBuffer: 1024, timeout: 5000 }),
    ).rejects.toMatchObject({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
    await expect(ExecHelper.execFile(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 50 })).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    const controller = new AbortController();
    const pending = ExecHelper.execFile(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { abortSignal: controller.signal, timeout: 5000 });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ABORT_ERR' });
  });

  it('retains output delivered after process exit until both pipes close', async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    const context: any = { child, output: { stdout: [], stderr: [], stdoutBytes: 0, stderrBytes: 0 }, maxBuffer: 1024, settled: false };
    let result: any;
    (ExecHelper as any).bindOutputHandlers(context, (code: string) => {
      throw new Error(code);
    });
    (ExecHelper as any).bindProcessHandlers(
      context,
      {},
      (value: any) => {
        result = value;
      },
      (error: Error) => {
        throw error;
      },
    );
    child.stdout.write('worktree main\n');
    child.emit('exit', 0, null);
    expect(result).toBeUndefined();
    child.stdout.write('\nworktree managed\n');
    child.stderr.write('last diagnostic');
    child.emit('close', 0, null);
    expect(result).toEqual({ stdout: 'worktree main\n\nworktree managed\n', stderr: 'last diagnostic', exitCode: 0, signal: null });
  });
});
