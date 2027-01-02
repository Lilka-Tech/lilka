import { describe, expect, it, spyOn } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { SHELL_SHARED, SHELL_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-shell-tools.data';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';

describe('DotAgentsScriptRunnerService', () => {
  it('spawns scripts via process.execPath with BUN_BE_BUN=1 even when bun is absent from PATH', async () => {
    const runner = new DotAgentsScriptRunnerService();
    const previousPath = process.env.PATH;
    process.env.PATH = '';
    try {
      const result = await runner.execute({
        files: {
          'check.ts':
            'export default async (input: { value: number }) => ({ doubled: input.value * 2, bunBeBun: process.env.BUN_BE_BUN ?? null, execPath: process.execPath });',
        },
        entrypoint: 'check.ts',
        args: { value: 21 },
      });

      expect(result).toEqual({
        doubled: 42,
        bunBeBun: '1',
        execPath: process.execPath,
      });
    } finally {
      if (previousPath === undefined) delete process.env.PATH;
      else process.env.PATH = previousPath;
    }
  });

  it('surfaces thrown tool errors as clean structured BadRequestException without raw JS source snippets', async () => {
    const runner = new DotAgentsScriptRunnerService();
    let caught: any;
    try {
      await runner.execute({
        files: {
          'fail.ts': `export default async () => {
  const err = new Error('File or directory not found: "missing.ts"') as NodeJS.ErrnoException;
  err.code = 'ENOENT';
  throw err;
};`,
        },
        entrypoint: 'fail.ts',
        args: {},
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    expect(caught.getResponse()).toEqual({
      code: 'ENOENT',
      message: 'File or directory not found: "missing.ts"',
    });
    expect(String(caught.message)).not.toContain('export default');
    expect(String(caught.message)).not.toContain('__lilka_runner__');
  });

  it('accepts extended script timeouts up to 30 minutes while still enforcing short explicit timeouts', async () => {
    const runner = new DotAgentsScriptRunnerService();
    const ok = await runner.execute({
      files: { 'fast.ts': 'export default async () => ({ ok: true });' },
      entrypoint: 'fast.ts',
      args: {},
      timeoutMs: 1_800_000,
    });
    expect(ok).toEqual({ ok: true });

    await expect(
      runner.execute({
        files: { 'hang.ts': 'export default async () => new Promise(() => {});' },
        entrypoint: 'hang.ts',
        args: {},
        timeoutMs: 1000,
      }),
    ).rejects.toThrow(/timeout/i);
  }, 10_000);

  it('runs seeded run_shell with >250 KiB output without tripping DEFAULT_MAX_OUTPUT_BYTES (G9)', async () => {
    const runner = new DotAgentsScriptRunnerService();
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-runner-shell-g9-'));
    const runShellSpec = SHELL_TOOL_SPECS.find((spec) => spec.slug === 'run_shell')!;
    let spillPath: string | undefined;
    try {
      const command =
        process.platform === 'win32'
          ? "node -e \"for(let i=0;i<6000;i++) console.log('out-'+i+'-'+'a'.repeat(40))\""
          : 'i=0; while [ $i -lt 5500 ]; do printf "out-%05d-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\n" "$i"; i=$((i+1)); done';
      const result = (await runner.execute({
        files: {
          '_shell.ts': SHELL_SHARED,
          'run_shell.ts': runShellSpec.source,
        },
        entrypoint: 'run_shell.ts',
        args: { command, timeoutMs: 15_000 },
        context: { projectRoot: workspace },
        timeoutMs: 20_000,
      })) as { exitCode: number | null; truncated?: boolean; fullOutputPath?: string; output: string };

      spillPath = result.fullOutputPath;
      expect(result.exitCode).toBe(0);
      expect(result.truncated).toBe(true);
      expect(result.fullOutputPath).toBeTruthy();
      expect('stdout' in result).toBe(false);
      expect(Buffer.byteLength(JSON.stringify(result), 'utf8')).toBeLessThan(24 * 1024);
    } finally {
      if (spillPath) await rm(spillPath, { force: true });
      await rm(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it('skips starting the ephemeral Bun.serve RPC server when capabilities are unneeded, and starts it when needed', async () => {
    const runner = new DotAgentsScriptRunnerService();
    const serveSpy = spyOn(Bun, 'serve');
    const baseWorkspace = { projectId: 'p1', projectRoot: tmpdir(), agentsRoot: tmpdir(), globalAgentsRoot: tmpdir(), cwd: tmpdir() };
    const baseSession = { runId: null, conversationId: null, taskId: null, principal: null };
    const baseActor = { kind: 'agent' as const, id: 'a1', name: 'tester', depth: 0 };
    const noopLog = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

    const unavailableCtx: DotAgentsContext = {
      model: {
        id: 'unavailable',
        provider: 'unavailable',
        generateText: async () => {
          throw new Error('unavailable');
        },
        generateObject: async () => {
          throw new Error('unavailable');
        },
      },
      actor: baseActor,
      workspace: baseWorkspace,
      session: baseSession,
      log: noopLog,
      host: {},
    };

    const liveModelCtx: DotAgentsContext = {
      ...unavailableCtx,
      model: {
        id: 'openai/gpt-4o-mini',
        provider: 'openai',
        generateText: async (req) => ({ text: `reply:${req.prompt ?? ''}` }),
        generateObject: async () => ({ object: {} as never }),
      },
    };

    try {
      // 1. Unavailable model context -> no Bun.serve
      const r1 = await runner.execute({
        files: {
          'pure.ts':
            'export default async (input: { n: number }, ctx: { workspace: { projectId: string } }) => ({ n: input.n + 1, pid: ctx.workspace.projectId });',
        },
        entrypoint: 'pure.ts',
        args: { n: 5 },
        dotAgentsContext: unavailableCtx,
      });
      expect(r1).toEqual({ n: 6, pid: 'p1' });
      expect(serveSpy).not.toHaveBeenCalled();

      // 2. Live model context, but pure script never touches model/decisions/media -> still no Bun.serve
      const r2 = await runner.execute({
        files: { 'pure2.ts': 'export default async (input: { x: string }) => ({ upper: input.x.toUpperCase() });' },
        entrypoint: 'pure2.ts',
        args: { x: 'fast' },
        dotAgentsContext: liveModelCtx,
      });
      expect(r2).toEqual({ upper: 'FAST' });
      expect(serveSpy).not.toHaveBeenCalled();

      // 3. Script actually calls ctx.model.generateText -> starts Bun.serve and bridges RPC
      const r3 = await runner.execute({
        files: {
          'llm.ts':
            'export default async (input: { q: string }, ctx: { model: { generateText: (req: { prompt: string }) => Promise<{ text: string }> } }) => await ctx.model.generateText({ prompt: input.q });',
        },
        entrypoint: 'llm.ts',
        args: { q: 'ping' },
        dotAgentsContext: liveModelCtx,
      });
      expect(r3).toEqual({ text: 'reply:ping' });
      expect(serveSpy).toHaveBeenCalledTimes(1);
    } finally {
      serveSpy.mockRestore();
    }
  });

  it('kills grandchild processes spawned by scripts on timeout without leaking orphans (G8)', async () => {
    if (process.platform === 'win32') return;
    const runner = new DotAgentsScriptRunnerService();
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-runner-g8-'));
    const pidFile = join(workspace, 'grandchild.pid');
    try {
      await expect(
        runner.execute({
          files: {
            'spawn-child.ts': `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
export default async (input: { pidFile: string }) => {
  const child = spawn('/bin/sh', ['-c', 'sleep 60'], { stdio: ['ignore', 'pipe', 'pipe'] });
  writeFileSync(input.pidFile, String(child.pid ?? ''), 'utf8');
  return new Promise(() => {});
};`,
          },
          entrypoint: 'spawn-child.ts',
          args: { pidFile },
          timeoutMs: 1_000,
        }),
      ).rejects.toThrow(/timeout/i);

      const childPid = Number((await readFile(pidFile, 'utf8')).trim());
      expect(Number.isInteger(childPid) && childPid > 0).toBe(true);

      let alive = false;
      try {
        process.kill(childPid, 0);
        alive = true;
      } catch (error) {
        expect((error as NodeJS.ErrnoException).code).toBe('ESRCH');
      }
      if (alive) {
        try {
          process.kill(childPid, 'SIGKILL');
        } catch {
          // ignore
        }
      }
      expect(alive).toBe(false);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }, 10_000);
});
