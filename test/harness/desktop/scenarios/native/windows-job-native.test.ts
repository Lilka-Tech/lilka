/** External native gate. Skipped on non-Windows is NOT a native pass. No real ACP/model or personal workspace. */
import { expect, test } from 'bun:test';
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnWindowsJob } from '@/server/shared/helpers/windows-job-process';

const native = test.skipIf(process.platform !== 'win32');
function privateEnvironment(root: string): NodeJS.ProcessEnv {
  return { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root };
}
function line(child: ChildProcess): Promise<{ pid: number; grandchildPid: number }> {
  return new Promise((resolve, reject) => {
    let data = '';
    const timer = setTimeout(() => reject(Error('OWNED_TREE_READY_TIMEOUT')), 5000);
    const fail = () => {
      clearTimeout(timer);
      reject(Error('OWNED_TREE_EXITED_EARLY'));
    };
    child.once('exit', fail);
    child.stdout!.on('data', (chunk) => {
      data += String(chunk);
      if (data.length > 1024) {
        clearTimeout(timer);
        reject(Error('OWNED_TREE_OUTPUT_BUDGET'));
        return;
      }
      if (data.includes('\n')) {
        clearTimeout(timer);
        child.removeListener('exit', fail);
        resolve(JSON.parse(data.slice(0, data.indexOf('\n'))));
      }
    });
  });
}
native(
  'actual Windows job contains a detached grandchild, acknowledges zero, and leaves unrelated sentinel alive',
  async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lilka-windows-job-native-'));
    let sentinel: ChildProcess | undefined, owned: ReturnType<typeof spawnWindowsJob> | undefined;
    try {
      const env = privateEnvironment(root);
      sentinel = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: root, env, stdio: 'ignore', windowsHide: true });
      expect(sentinel.pid).toBeGreaterThan(0);
      const program =
        "const {spawn}=require('node:child_process');const p=spawn(process.execPath,['-e',\"process.on('SIGTERM',()=>{});console.log(process.pid);setInterval(()=>{},1000)\"],{detached:true,stdio:['ignore','pipe','inherit']});p.stdout.once('data',data=>console.log(JSON.stringify({pid:process.pid,grandchildPid:Number(String(data).trim())})));process.on('SIGTERM',()=>{});setInterval(()=>{},1000)";
      owned = spawnWindowsJob(process.execPath, ['-e', program], { cwd: root, env });
      const ready = line(owned.child);
      await owned.ready;
      const tree = await ready;
      expect(tree.pid).toBe(owned.snapshot().providerPid);
      expect(tree.grandchildPid).toBeGreaterThan(0);
      expect(() => process.kill(sentinel!.pid!, 0)).not.toThrow();
      await owned.terminate();
      expect(owned.snapshot().empty).toBe(true);
      expect(owned.child.exitCode !== null || owned.child.signalCode !== null).toBe(true);
      expect(() => process.kill(tree.pid, 0)).toThrow();
      expect(() => process.kill(tree.grandchildPid, 0)).toThrow();
      expect(() => process.kill(sentinel!.pid!, 0)).not.toThrow();
    } finally {
      let ownershipFailure: unknown;
      try {
        await owned?.terminate();
      } catch (error) {
        ownershipFailure = error;
      }
      if (sentinel?.pid && sentinel.exitCode === null && sentinel.signalCode === null) {
        const exit = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('SENTINEL_EXIT_NOT_CONFIRMED')), 3000);
          sentinel!.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
        sentinel.kill('SIGKILL');
        await exit;
      }
      if (!ownershipFailure) await rm(root, { recursive: true, force: true });
      else throw new Error(`WINDOWS_NATIVE_CLEANUP_INCOMPLETE:private root preserved at ${root}`, { cause: ownershipFailure });
    }
  },
  15000,
);
