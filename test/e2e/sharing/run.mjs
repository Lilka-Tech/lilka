import { mkdir, rm, writeFile } from 'node:fs/promises';
import { compose, diagnostics, report } from './docker.mjs';

async function setup() {
  await compose(['build', 'lilka-a']);
  await compose(['run', '--rm', '--no-deps', 'lilka-a', 'git', 'init', '--quiet', '/workspace']);
  for (const instance of ['a', 'b']) {
    await compose(['run', '--rm', '--no-deps', `lilka-${instance}`, 'git', 'config', '--global', 'user.name', `Sharing ${instance.toUpperCase()}`]);
    await compose(['run', '--rm', '--no-deps', `lilka-${instance}`, 'git', 'config', '--global', 'user.email', `sharing-${instance}@example.invalid`]);
  }
}
async function start() {
  await compose(['up', '-d', '--wait', '--wait-timeout', '180']);
}
async function test() {
  const { runScenarios } = await import('./scenarios.mjs');
  await runScenarios();
}

if (import.meta.main) {
  const action = process.argv[2] ?? 'all';
  const startedAt = new Date().toISOString();
  let failure;
  try {
    if (action === 'all') {
      // A failed build/boot must never leave a previous successful scenario report.
      await rm(report, { recursive: true, force: true });
      await mkdir(report, { recursive: true });
      await compose(['down', '-v', '--remove-orphans']);
      await setup();
      await start();
      await test();
    } else if (action === 'setup') await setup();
    else if (action === 'start') await start();
    else if (action === 'test') await test();
    else if (action === 'stop') await compose(['stop']);
    else if (action === 'cleanup') await compose(['down', '-v', '--remove-orphans']);
    else throw new Error(`Unknown action ${action}; use all/setup/start/test/stop/cleanup`);
  } catch (error) {
    failure = String(error);
    console.error(error);
    process.exitCode = 1;
  } finally {
    const recordsEvidence = ['all', 'start', 'test'].includes(action);
    for (const operation of [
      ...(recordsEvidence ? [diagnostics] : []),
      ...(action === 'all' && !process.env.LILKA_SHARING_KEEP ? [() => compose(['down', '-v', '--remove-orphans'])] : []),
    ]) {
      try {
        await operation();
      } catch (error) {
        console.error(error);
        failure = [failure, String(error)].filter(Boolean).join('\n');
        process.exitCode = 1;
      }
    }
    if (recordsEvidence) {
      await mkdir(report, { recursive: true });
      await writeFile(
        `${report}/run.json`,
        JSON.stringify({ action, startedAt, finishedAt: new Date().toISOString(), status: failure ? 'failed' : 'passed', error: failure }, null, 2),
      );
    }
    console.log(`Sharing diagnostics: ${report}`);
  }
}
