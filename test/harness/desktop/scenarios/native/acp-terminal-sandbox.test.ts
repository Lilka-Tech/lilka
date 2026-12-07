import { expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createSandboxedTerminalCommand } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { createHarnessEnvironment } from '../../runner/environment.mjs';

// Host-macos lane: this helper installs its own Seatbelt policy. Applying it
// inside inherited H01 Seatbelt cannot validate the positive launch canary.
// All inputs, HOME and sentinels are synthetic and private; no provider is used.
const native = process.platform === 'darwin' ? it : it.skip;
async function scope(run: (environment: any, workspace: string, outside: string) => Promise<void>) {
  const environment = await createHarnessEnvironment();
  try {
    const workspace = path.join(environment.paths.workspaces, 'project');
    const outside = path.join(environment.paths.tmp, 'outside');
    await mkdir(workspace, { recursive: true });
    await mkdir(outside, { recursive: true });
    await run(environment, await realpath(workspace), await realpath(outside));
  } finally {
    await environment.cleanup();
  }
}
function execute(environment: any, workspace: string, command: string, args: string[]) {
  const sandboxed = createSandboxedTerminalCommand(command, args, workspace);
  const result = spawnSync(sandboxed.command, sandboxed.args, {
    cwd: workspace,
    env: environment.env,
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 8192,
    killSignal: 'SIGKILL',
  });
  const diagnostic = JSON.stringify({
    status: result.status,
    signal: result.signal,
    error: result.error ? { name: result.error.name, message: result.error.message.slice(0, 1024) } : null,
    stderr: String(result.stderr ?? '').slice(0, 2048),
  });
  if (result.error || result.signal || result.status === null) throw new Error(`NATIVE_SANDBOX_LAUNCH_FAILED ${diagnostic}`);
  return { ...result, diagnostic };
}
async function canary(environment: any, workspace: string) {
  const inside = path.join(workspace, 'inside.txt');
  const result = execute(environment, workspace, '/bin/sh', ['-c', 'printf OWNED_INSIDE > "$1"', 'fixture', inside]);
  expect(result.status, result.diagnostic).toBe(0);
  expect(await readFile(inside, 'utf8')).toBe('OWNED_INSIDE');
  const readable = execute(environment, workspace, '/bin/cat', [inside]);
  expect(readable.status, readable.diagnostic).toBe(0);
  expect(readable.stdout).toBe('OWNED_INSIDE');
}
native('native terminal permits workspace write before denying outside write with unchanged sentinel', async () => {
  await scope(async (environment, workspace, outside) => {
    await canary(environment, workspace);
    const sentinel = path.join(outside, 'sentinel.txt');
    await writeFile(sentinel, 'UNCHANGED');
    const result = execute(environment, workspace, '/bin/sh', ['-c', 'printf ESCAPED > "$1"', 'fixture', sentinel]);
    expect(result.status, result.diagnostic).not.toBe(0);
    expect(result.stderr).toContain('Operation not permitted');
    expect(await readFile(sentinel, 'utf8')).toBe('UNCHANGED');
  });
});
native('native terminal permits owned reads before denying private HOME read', async () => {
  await scope(async (environment, workspace) => {
    await canary(environment, workspace);
    const sentinel = path.join(environment.paths.home, 'secret.txt');
    await writeFile(sentinel, 'OWNED_HOME_SECRET');
    const result = execute(environment, workspace, '/bin/cat', [sentinel]);
    expect(result.status, result.diagnostic).not.toBe(0);
    expect(result.stderr).toContain('Operation not permitted');
    expect(result.stdout).not.toContain('OWNED_HOME_SECRET');
  });
});
native('native terminal permits owned reads before denying private shared-temp read', async () => {
  await scope(async (environment, workspace, outside) => {
    await canary(environment, workspace);
    const sentinel = path.join(outside, 'secret.txt');
    await writeFile(sentinel, 'OWNED_TEMP_SECRET');
    const result = execute(environment, workspace, '/bin/cat', [sentinel]);
    expect(result.status, result.diagnostic).not.toBe(0);
    expect(result.stderr).toContain('Operation not permitted');
    expect(result.stdout).not.toContain('OWNED_TEMP_SECRET');
  });
});
