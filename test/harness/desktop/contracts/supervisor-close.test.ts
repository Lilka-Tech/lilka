import { expect, spyOn, test } from 'bun:test';
import { createHarnessEnvironment } from '../runner/environment.mjs';
import { createHarnessSupervisor } from '../runner/supervisor.mjs';

async function firstLine(child: any): Promise<string> {
  let output = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Fixture readiness timeout')), 3000);
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk;
      const end = output.indexOf('\n');
      if (end >= 0) {
        clearTimeout(timer);
        resolve(output.slice(0, end));
      }
    });
    child.once('error', reject);
  });
}

test('supervisor retains ownership after cleanup failure and permits a later cleanup retry', async () => {
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 25 });
  const realKill = process.kill.bind(process);
  let deny = true;
  let child: any;
  let spy: ReturnType<typeof spyOn> | undefined;
  try {
    child = await supervisor.spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"], {
      cwd: environment.root,
    });
    await firstLine(child);
    spy = spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (pid === child.pid && signal !== 0 && deny) throw Object.assign(new Error('synthetic signal denial'), { code: 'EPERM' });
      return realKill(pid, signal);
    });
    await expect(supervisor.close()).rejects.toThrow('ownership retained');
    expect(supervisor.snapshot().some((row: any) => row.pid === child.pid)).toBe(true);
    deny = false;
    const results = await Promise.all([supervisor.close(), supervisor.close()]);
    expect(results.every((result) => result.status === 'exit-confirmed')).toBe(true);
    expect(() => realKill(child.pid, 0)).toThrow();
    await expect(supervisor.spawn(process.execPath, ['-e', ''])).rejects.toThrow('closed');
  } finally {
    spy?.mockRestore();
    await supervisor.close();
    await environment.cleanup();
  }
}, 15000);

test('ledger retains a discovered detached child after its launcher exits and cleanup removes only owned PIDs', async () => {
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 50 });
  try {
    const descendantCode = "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)";
    const launcherCode = `import {spawn} from 'node:child_process';const c=spawn(process.execPath,['-e',${JSON.stringify(descendantCode)}],{detached:true,stdio:['ignore','pipe','ignore']});c.stdout.once('data',()=>console.log(JSON.stringify({pid:c.pid})));process.stdin.once('data',()=>process.exit(0));`;
    const launcher = await supervisor.spawn(process.execPath, ['-e', launcherCode], { cwd: environment.root, stdio: ['pipe', 'pipe', 'pipe'] });
    const descendant = JSON.parse(await firstLine(launcher)).pid;
    expect(supervisor.snapshot().some((row: any) => row.pid === descendant)).toBe(true);
    const exited = new Promise((resolve) => launcher.once('close', resolve));
    launcher.stdin.write('exit\n');
    await exited;
    expect(supervisor.snapshot().some((row: any) => row.pid === descendant)).toBe(true);
    expect(() => supervisor.register(process.pid, 'foreign-sentinel')).toThrow('Unowned');
    await supervisor.close();
    expect(() => process.kill(descendant, 0)).toThrow();
    expect(process.kill(process.pid, 0)).toBe(true);
  } finally {
    await supervisor.close();
    await environment.cleanup();
  }
}, 15000);

test('stopOwned confirms exit, retains ledger and permits another incarnation before permanent close', async () => {
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 25 });
  try {
    const first = await supervisor.spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"], {
      cwd: environment.root,
    });
    await firstLine(first);
    const stop = supervisor.stopOwned();
    await expect(supervisor.spawn(process.execPath, ['-e', ''])).rejects.toThrow('stopping');
    const stopped = await stop;
    expect(stopped.remaining).toBe(0);
    expect(supervisor.snapshot()).toEqual([]);
    expect(() => process.kill(first.pid!, 0)).toThrow();
    const second = await supervisor.spawn(process.execPath, ['-e', "console.log('ready');setInterval(()=>{},1000)"], { cwd: environment.root });
    await firstLine(second);
    expect(second.pid).not.toBe(first.pid);
    const done = await supervisor.close();
    expect(done.ownedCount).toBeGreaterThanOrEqual(2);
    expect(done.remaining).toBe(0);
    await expect(supervisor.stopOwned()).rejects.toThrow('closed');
    await expect(supervisor.spawn(process.execPath, ['-e', ''])).rejects.toThrow('closed');
    const { readFile } = await import('node:fs/promises');
    const evidence = JSON.parse(await readFile(environment.paths.artifacts + '/process-ledger.json', 'utf8'));
    expect(evidence.stopHistory.length).toBe(2);
    expect(evidence.ledger.some((p: any) => p.pid === first.pid)).toBe(true);
    expect(evidence.ledger.some((p: any) => p.pid === second.pid)).toBe(true);
  } finally {
    await supervisor.close();
    await environment.cleanup();
  }
}, 15000);

test('failed stopOwned retains identities, refuses new launches, and a later retry can reopen spawning', async () => {
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 25 });
  const realKill = process.kill.bind(process);
  let deny = true;
  let spy: any;
  try {
    const child = await supervisor.spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"], {
      cwd: environment.root,
    });
    await firstLine(child);
    spy = spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (pid === child.pid && signal !== 0 && deny) throw Object.assign(Error('stop denial'), { code: 'EPERM' });
      return realKill(pid, signal);
    });
    await expect(supervisor.stopOwned()).rejects.toThrow('ownership retained');
    await expect(supervisor.spawn(process.execPath, ['-e', ''])).rejects.toThrow('cleanup retry');
    expect(supervisor.snapshot().some((p: any) => p.pid === child.pid)).toBe(true);
    deny = false;
    expect((await supervisor.stopOwned()).remaining).toBe(0);
    const next = await supervisor.spawn(process.execPath, ['-e', "console.log('ready');setInterval(()=>{},1000)"], { cwd: environment.root });
    await firstLine(next);
    expect(supervisor.snapshot().some((p: any) => p.pid === next.pid)).toBe(true);
  } finally {
    spy?.mockRestore();
    await supervisor.close();
    await environment.cleanup();
  }
}, 15000);

test('stopOwned includes a spawn already in flight before process registration', async () => {
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 25 });
  try {
    const launching = supervisor.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: environment.root });
    const stopping = supervisor.stopOwned();
    const child = await launching;
    expect((await stopping).remaining).toBe(0);
    expect(() => process.kill(child.pid!, 0)).toThrow();
    expect(supervisor.snapshot()).toEqual([]);
  } finally {
    await supervisor.close();
    await environment.cleanup();
  }
}, 10000);

test('explicit SIGKILL stop confirms owned exit without grace, preserves sentinel and accepts next incarnation', async () => {
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 10000 });
  try {
    const child = await supervisor.spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"], {
      cwd: environment.root,
    });
    await firstLine(child);
    await expect(supervisor.stopOwned({ initialSignal: 'SIGINT' })).rejects.toThrow('Only SIGTERM or SIGKILL');
    expect(supervisor.snapshot().some((row: any) => row.pid === child.pid)).toBe(true);
    const start = performance.now(),
      result = await supervisor.stopOwned({ initialSignal: 'SIGKILL' });
    expect(result.status).toBe('exit-confirmed');
    expect(result.signal).toBe('SIGKILL');
    expect(performance.now() - start).toBeLessThan(5000);
    expect(() => process.kill(child.pid, 0)).toThrow();
    expect(process.kill(process.pid, 0)).toBe(true);
    const { readFile } = await import('node:fs/promises');
    const ledger = JSON.parse(await readFile(`${environment.paths.artifacts}/process-ledger.json`, 'utf8'));
    expect(ledger.stopHistory.at(-1).signal).toBe('SIGKILL');
    const next = await supervisor.spawn(process.execPath, ['-e', "console.log('ready');setInterval(()=>{},1000)"], { cwd: environment.root });
    await firstLine(next);
    await supervisor.stopOwned({ initialSignal: 'SIGKILL' });
    expect(() => process.kill(next.pid, 0)).toThrow();
    await expect(supervisor.spawn(process.execPath, [], { cwd: '/private/nonexistent-fixture-directory' })).rejects.toThrow();
    await supervisor.stopOwned({ initialSignal: 'SIGKILL' });
    expect(supervisor.snapshot()).toHaveLength(0);
  } finally {
    await supervisor.close();
    await environment.cleanup();
  }
}, 15000);
