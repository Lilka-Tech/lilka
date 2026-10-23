import { describe, expect, test } from 'bun:test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate: () => Promise<boolean> | boolean) {
  const deadline = performance.now() + 6000;
  while (!(await predicate())) {
    if (performance.now() > deadline) throw new Error('fixture deadline');
    await wait(25);
  }
}
const live = (pid: number) => {
  try {
    return !execFileSync('/bin/ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' })
      .trim()
      .startsWith('Z');
  } catch {
    return false;
  }
};
const pgid = (pid: number) => Number(execFileSync('/bin/ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).trim());

describe('P03 owned POSIX ACP process trees', () => {
  for (const detached of [false, true])
    test(`kills an owned ${detached ? 'observed setsid' : 'inherited PGID'} grandchild and preserves a foreign sentinel`, async () => {
      if (process.platform === 'win32') {
        throw new Error('UNSUPPORTED: Windows requires a Job Object fixture runner');
      }
      const directory = await mkdtemp(path.join(tmpdir(), 'lilka-owned-tree-'));
      const ready = path.join(directory, 'ready.json');
      const manager = new AcpProcessManager(createPinoLoggerMock() as any);
      const sentinel = spawn(process.execPath, ['--no-env-file', '-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
      const grand = `import{writeFileSync}from'node:fs';process.on('SIGTERM',()=>{});writeFileSync(${JSON.stringify(ready)},JSON.stringify({pid:process.pid}));setInterval(()=>{},1000)`;
      const root = `import{spawn}from'node:child_process';spawn(process.execPath,['--no-env-file','-e',${JSON.stringify(grand)}],{detached:${detached},stdio:'ignore'});setTimeout(()=>process.exit(0),1800);setInterval(()=>{},1000)`;
      const processHandle = manager.spawn({
        id: 'private-fixture',
        acpCommand: process.execPath,
        acpArgs: JSON.stringify(['--no-env-file', '-e', root]),
      } as any);
      let grandPid: number | undefined;
      try {
        await until(async () => {
          try {
            grandPid = JSON.parse(await readFile(ready, 'utf8')).pid;
            return true;
          } catch {
            return false;
          }
        });
        const group = pgid(processHandle.child.pid!);
        expect(group).toBe(processHandle.child.pid!);
        expect(pgid(sentinel.pid!)).not.toBe(group);
        expect(pgid(grandPid!)).toBe(detached ? grandPid! : group);
        if (detached) {
          // Root exits only after the shared monitor has had time to establish this descendant's identity.
          await until(() => processHandle.child.exitCode !== null || processHandle.child.signalCode !== null);
        }
        await processHandle.terminate!();
        await until(() => !live(grandPid!));
        expect(live(grandPid!)).toBe(false);
        expect(live(sentinel.pid!)).toBe(true);
        await manager.onApplicationShutdown();
      } finally {
        await processHandle.terminate!().catch(() => {});
        if (grandPid && live(grandPid)) process.kill(grandPid, 'SIGKILL');
        sentinel.kill('SIGKILL');
        await new Promise((resolve) => (sentinel.exitCode !== null || sentinel.signalCode !== null ? resolve(undefined) : sentinel.once('exit', resolve)));
        await rm(directory, { recursive: true, force: true });
      }
    }, 15000);
});
