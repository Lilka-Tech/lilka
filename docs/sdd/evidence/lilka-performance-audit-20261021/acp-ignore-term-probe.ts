import { AcpProcessManager } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts';
const logger = { info() {}, error() {} } as any;
const manager = new AcpProcessManager(logger);
const p = manager.spawn({ id: 'audit-ignore-term', acpCommand: '/opt/homebrew/bin/node', acpArgs: JSON.stringify(['/Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/acp-ignore-term-fixture.cjs']) } as any);
const pid = p.child.pid!;
let exited = false;
p.child.once('exit', () => { exited = true; });
try {
 await Promise.race([new Promise<void>(resolve => p.stdout.once('data', () => resolve())), new Promise((_,reject) => setTimeout(() => reject(Error('ready timeout')), 2000))]);
 p.kill();
 await Bun.sleep(350);
 let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
 console.log(JSON.stringify({ stage:'after_manager_kill', pid, childKilled:p.child.killed, exited, alive, exitCode:p.child.exitCode, signalCode:p.child.signalCode }));
 p.kill();
 await Bun.sleep(150);
 console.log(JSON.stringify({ stage:'after_second_manager_kill', pid, childKilled:p.child.killed, exited }));
} finally {
 if (!exited) { try { process.kill(pid, 'SIGKILL'); } catch {} }
 await Promise.race([new Promise<void>(resolve => exited ? resolve() : p.child.once('exit', () => resolve())), Bun.sleep(2000)]);
 let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
 console.log(JSON.stringify({ stage:'fixture_cleanup', pid, alive, exited, signalCode:p.child.signalCode }));
}
