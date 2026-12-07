import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runWithHarnessSignals } from '../../runner/cancellation.mjs';

test('signal handlers stay installed through awaited fixture cleanup and are disposed after interruption', async () => {
  const target = new EventEmitter();
  let closed = false;
  const operation = runWithHarnessSignals(
    async ({ signal }: any) => {
      try {
        await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
      } finally {
        expect(target.listenerCount('SIGINT')).toBe(1);
        await new Promise((r) => setTimeout(r, 15));
        closed = true;
      }
    },
    { target },
  );
  target.emit('SIGINT');
  await expect(operation).rejects.toThrow('Harness interrupted by SIGINT');
  expect(closed).toBe(true);
  expect(target.listenerCount('SIGINT')).toBe(0);
  expect(target.listenerCount('SIGTERM')).toBe(0);
  await expect(
    runWithHarnessSignals(
      async () => {
        target.emit('SIGTERM');
        return { status: 'passed' };
      },
      { target },
    ),
  ).rejects.toThrow('SIGTERM');
  expect(target.listenerCount('SIGTERM')).toBe(0);
});

test('actual SIGINT orchestrator awaits owned child cleanup and fixture close while leaving an external sentinel alive', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'lilka-signal-contract-'));
  const node = process.env.LILKA_HARNESS_NODE_PATH ?? 'node';
  const sentinel = spawn(node, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
  const url = (name: string) => new URL('../../runner/' + name, import.meta.url).href;
  const script = `import {runWithHarnessSignals} from ${JSON.stringify(url('cancellation.mjs'))};
 import {createHarnessEnvironment} from ${JSON.stringify(url('environment.mjs'))};
 import {createHarnessSupervisor} from ${JSON.stringify(url('supervisor.mjs'))};
 import {writeFile} from 'node:fs/promises';
 const environment=await createHarnessEnvironment();const supervisor=await createHarnessSupervisor({environment,graceMs:100});let child;let report;
 try{await runWithHarnessSignals(async({signal})=>{try{
 child=await supervisor.spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{});console.log('fixture-ready');setInterval(()=>{},1000)"],{cwd:environment.root});
 await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);});
 console.log(JSON.stringify({ready:true,pid:child.pid}));
 await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 }finally{report=await supervisor.close();await new Promise(r=>setTimeout(r,30));await writeFile(${JSON.stringify(path.join(directory, 'fixture-closed'))},'awaited');}});
 }catch(error){await writeFile(${JSON.stringify(path.join(directory, 'result.json'))},JSON.stringify({code:error.code,cleanup:report}));process.exitCode=130;}
 finally{await environment.cleanup();}`;
  const child = spawn(node, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '',
    stderr = '';
  child.stderr.on('data', (x) => (stderr += x));
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('close', resolve);
    child.once('error', reject);
  });
  let ownedPid: number | undefined;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    ownedPid = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('signal fixture readiness timeout: ' + stderr)), 10000);
      child.stdout.on('data', (x) => {
        output += x;
        const line = output.split('\n').find((x) => x.startsWith('{'));
        if (line) {
          clearTimeout(timer);
          resolve(JSON.parse(line).pid);
        }
      });
    });
    child.kill('SIGINT');
    await new Promise((r) => setTimeout(r, 10));
    child.kill('SIGTERM');
    const code = await Promise.race([
      exit,
      new Promise((_, reject) => {
        stopTimer = setTimeout(() => reject(Error('cooperative cleanup timeout: ' + stderr)), 10000);
      }),
    ]);
    expect(code).toBe(130);
    expect(await readFile(path.join(directory, 'fixture-closed'), 'utf8')).toBe('awaited');
    const result = JSON.parse(await readFile(path.join(directory, 'result.json'), 'utf8'));
    expect(result.code).toBe('HARNESS_INTERRUPTED');
    expect(result.cleanup.status).toBe('exit-confirmed');
    expect(result.cleanup.remaining).toBe(0);
    expect(() => process.kill(ownedPid!, 0)).toThrow();
    expect(process.kill(sentinel.pid!, 0)).toBe(true);
  } finally {
    clearTimeout(stopTimer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    sentinel.kill('SIGKILL');
    await exit;
    await rm(directory, { recursive: true, force: true });
  }
}, 20000);
