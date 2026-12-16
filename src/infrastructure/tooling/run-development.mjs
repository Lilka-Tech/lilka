import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import commands from './development-commands.json' with { type: 'json' };
import { developmentEnvironment, testDevelopmentEnvironment } from './development-environment.mjs';

const command = commands[process.argv[2]];
if (!command) throw new Error('Expected a known development command');
const env = process.argv[2] === 'start:test' ? testDevelopmentEnvironment() : developmentEnvironment();
mkdirSync(env.LILKA_DATA_DIR, { recursive: true });
console.log(`[development] data: ${env.LILKA_DATA_DIR}`);
const windows = process.platform === 'win32';
const child = windows
  ? spawn(command, { env, stdio: 'inherit', shell: true })
  : spawn('bash', ['-o', 'pipefail', '-c', command], { env, stdio: 'inherit', detached: true });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => {
    try {
      if (windows) child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch {}
  });
child.once('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
