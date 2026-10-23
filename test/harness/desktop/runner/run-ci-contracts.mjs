import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarnessEnvironment } from './environment.mjs';
import { createHarnessSupervisor } from './supervisor.mjs';
import { sourceFingerprint, hashFile } from './packaged-runner.mjs';

const repoRoot = path.resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
const manifestPath = fileURLToPath(new URL('../desktop-ci-manifest.json', import.meta.url));
export async function loadCiManifest(file = manifestPath) {
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  if (manifest.version !== 1 || manifest.platform !== 'darwin' || !Array.isArray(manifest.groups) || !manifest.groups.length)
    throw new Error('CI_MANIFEST_INVALID');
  for (const value of Object.values(manifest.limits ?? {})) if (!Number.isSafeInteger(value) || value < 1) throw new Error('CI_LIMIT_INVALID');
  for (const key of ['testTimeoutMs', 'fileTimeoutMs', 'suiteTimeoutMs', 'maxProcesses', 'maxRssMiB', 'maxOutputBytes'])
    if (!manifest.limits?.[key]) throw new Error('CI_LIMIT_MISSING');
  const ids = new Set(),
    files = new Set();
  for (const group of manifest.groups) {
    if (
      !group.id ||
      ids.has(group.id) ||
      !['h01', 'host-macos'].includes(group.mode) ||
      !group.files?.length ||
      (group.mode === 'host-macos' && !group.hostReason)
    )
      throw new Error('CI_GROUP_INVALID');
    ids.add(group.id);
    for (const relative of group.files) {
      const absolute = path.resolve(repoRoot, relative);
      if (!absolute.startsWith(repoRoot + path.sep) || !/\.test\.[cm]?[jt]sx?$/.test(relative) || files.has(relative))
        throw new Error(`CI_FILE_INVALID:${relative}`);
      await readFile(absolute); // Missing coverage is a failure, never a skipped group.
      files.add(relative);
    }
  }
  return manifest;
}
/** Complete registered inventory, even for a selected-group run. No mtime attestation. */
export async function captureCiInputs({ workspaceRoot = repoRoot, manifestFile = manifestPath, manifest } = {}) {
  const root = await realpath(workspaceRoot),
    errors = [],
    files = [];
  let source = null,
    manifestSha256 = null;
  try {
    source = await sourceFingerprint(root);
  } catch (error) {
    errors.push({ input: 'sourceFingerprint', error: error.message });
  }
  try {
    manifestSha256 = createHash('sha256')
      .update(await readFile(manifestFile))
      .digest('hex');
  } catch (error) {
    errors.push({ input: 'manifest', error: error.code ?? error.message });
  }
  const registered = [...new Set(manifest.groups.flatMap((group) => group.files))].sort();
  for (const relative of registered) {
    let sha256 = null;
    try {
      const file = path.resolve(root, relative),
        canonical = await realpath(file);
      if (!canonical.startsWith(root + path.sep) || !file.startsWith(root + path.sep)) throw Error('CI_INPUT_PATH_ESCAPE');
      sha256 = await hashFile(file);
    } catch (error) {
      errors.push({ input: relative, error: error.code ?? error.message });
    }
    files.push({ path: relative, sha256 });
  }
  // Imported fixtures, launchers and compiler configuration are executable
  // inputs too. A stable registered test alone cannot attest their bytes.
  const supportFiles = [];
  try {
    const inventory = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'test', ':(glob)tsconfig*.json', ':(glob)bunfig.*'],
      { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
    )
      .split('\0')
      .filter(Boolean);
    for (const relative of [...new Set(inventory)].sort()) {
      let sha256 = null;
      try {
        const file = path.resolve(root, relative);
        try {
          await lstat(file);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          // Stable tracked deletions are part of a dirty checkout's input,
          // while missing registered tests above always remain a failure.
          supportFiles.push({ path: relative, sha256: null, state: 'deleted' });
          continue;
        }
        const canonical = await realpath(file);
        if (!canonical.startsWith(root + path.sep)) throw Error('CI_INPUT_PATH_ESCAPE');
        sha256 = await hashFile(file);
      } catch (error) {
        errors.push({ input: relative, error: error.code ?? error.message });
      }
      supportFiles.push({ path: relative, sha256, state: 'present' });
    }
  } catch (error) {
    errors.push({ input: 'supportInventory', error: error.message });
  }
  const canonical = { sourceFingerprint: source, manifestSha256, files, supportFiles, errors };
  return { ...canonical, sha256: createHash('sha256').update(JSON.stringify(canonical)).digest('hex'), capturedAtUtc: new Date().toISOString() };
}
export function assertCiInputsUnchanged(before, after) {
  if (!before || !after || before.errors.length || after.errors.length || before.sha256 !== after.sha256) throw Error('CI_INPUTS_CHANGED');
}
export function testCounts(output) {
  const clean = output.replace(/\x1b\[[0-9;]*m/g, '');
  const pass = [...clean.matchAll(/^\s*(\d+) pass\s*$/gm)].at(-1);
  const fail = [...clean.matchAll(/^\s*(\d+) fail\s*$/gm)].at(-1);
  return { passed: pass ? Number(pass[1]) : 0, failed: fail ? Number(fail[1]) : null };
}
async function runFile(group, relative, limits, deadline, signal) {
  const environment = await createHarnessEnvironment();
  if (group.id === 'private-disk-pressure-host') {
    if (group.mode !== 'host-macos') throw new Error('PRIVATE_DISK_CI_REQUIRES_HOST_CONTRACT');
    environment.env.LILKA_TEST_PRIVATE_DISK_PRESSURE = '1';
  }
  const supervisor = await createHarnessSupervisor({ environment, repoRoot });
  let child,
    timer,
    monitor,
    output = '',
    outputBytes = 0,
    error,
    code = null,
    isolation = null;
  const started = performance.now();
  try {
    signal.throwIfAborted();
    const config = JSON.parse(await readFile(path.join(repoRoot, 'tsconfig.json'), 'utf8'));
    config.compilerOptions.baseUrl = repoRoot;
    const configPath = path.join(environment.root, 'tsconfig.json');
    await writeFile(configPath, JSON.stringify(config));
    const args = ['--no-env-file', 'test', '--timeout', String(limits.testTimeoutMs), path.join(repoRoot, relative)];
    if (group.mode === 'h01') {
      isolation = await supervisor.proveIsolation();
      child = await supervisor.spawn(process.execPath, args, { cwd: environment.root, role: 'ci-isolated-file' });
    } else {
      // Trusted launcher owns this returned PID; tests inside establish their own
      // Seatbelt boundary. This mode never claims outer OS credential isolation.
      child = spawn(process.execPath, args, { cwd: repoRoot, env: environment.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      supervisor.register(child.pid, 'ci-host-contract-file', true);
      isolation = { enforcement: 'host-macos-contract-only', reason: group.hostReason, privateEnvironment: true };
    }
    const finished = new Promise((resolve, reject) => {
      child.once('close', resolve);
      child.once('error', reject);
      if (child.exitCode !== null) resolve(child.exitCode);
    });
    let rejectBudget;
    const budget = new Promise((_, reject) => {
      rejectBudget = reject;
    });
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk) => {
        outputBytes += chunk.length;
        output = (output + chunk.toString()).slice(-limits.maxOutputBytes);
        if (outputBytes > limits.maxOutputBytes) rejectBudget(new Error('CI_OUTPUT_BUDGET'));
      });
    const remaining = Math.min(limits.fileTimeoutMs, deadline - performance.now());
    if (remaining <= 0) throw new Error('CI_SUITE_DEADLINE');
    timer = setTimeout(() => rejectBudget(new Error('CI_FILE_DEADLINE')), remaining);
    monitor = setInterval(() => {
      try {
        signal.throwIfAborted();
        const live = supervisor.snapshot();
        if (live.length > limits.maxProcesses || live.reduce((sum, row) => sum + row.rssKiB, 0) > limits.maxRssMiB * 1024)
          throw new Error('CI_PROCESS_RESOURCE_BUDGET');
      } catch (failure) {
        rejectBudget(failure);
      }
    }, 250);
    code = await Promise.race([finished, budget]);
    const counts = testCounts(output);
    if (code !== 0 || counts.passed === 0 || counts.failed !== 0)
      throw new Error(`CI_TEST_FAILED:exit=${code},passed=${counts.passed},failed=${counts.failed}`);
  } catch (failure) {
    error = failure;
  } finally {
    clearTimeout(timer);
    clearInterval(monitor);
    try {
      await supervisor.close();
    } catch (failure) {
      error = error ? new AggregateError([error, failure], 'CI_TEST_AND_CLEANUP_FAILED') : failure;
    }
    let sourceSha256 = null;
    try {
      sourceSha256 = await hashFile(path.join(repoRoot, relative));
    } catch (failure) {
      error = error ?? new Error('CI_INPUTS_CHANGED');
    }
    const record = {
      group: group.id,
      file: relative,
      mode: group.mode,
      status: error ? 'failed' : 'passed',
      code,
      ...testCounts(output),
      durationMs: Math.round(performance.now() - started),
      sourceSha256,
      isolation,
      error: error?.message,
      artifacts: environment.paths.artifacts,
    };
    await writeFile(path.join(environment.paths.artifacts, 'ci-file.json'), JSON.stringify(record, null, 2));
    await writeFile(path.join(environment.paths.artifacts, 'output.log'), output);
    await environment.cleanup({ preserveArtifacts: true });
    console.log(`${record.status.toUpperCase()} ${relative} (${record.passed} pass, ${record.failed} fail) ${record.durationMs}ms`);
    if (error) console.error(output.slice(-24000), error);
    return record;
  }
}
export async function runCiContracts({ groups: requested } = {}) {
  if (process.platform !== 'darwin') throw new Error('UNSUPPORTED: desktop CI requires macOS Seatbelt and native ownership gates');
  const manifest = await loadCiManifest();
  const groups = requested ? manifest.groups.filter((group) => requested.includes(group.id)) : manifest.groups;
  if (!groups.length || requested?.some((id) => !groups.some((group) => group.id === id))) throw new Error('CI_GROUP_SELECTION_INVALID');
  const evidence = await createHarnessEnvironment();
  const stop = new AbortController();
  const interrupted = () => stop.abort(new Error('CI_INTERRUPTED'));
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  const results = [],
    deadline = performance.now() + manifest.limits.suiteTimeoutMs;
  let failure;
  const inputAttestation = { before: null, after: null, status: 'not-captured' };
  try {
    inputAttestation.before = await captureCiInputs({ manifest });
    if (inputAttestation.before.errors.length) throw Error('CI_INPUTS_CHANGED');
    inputAttestation.status = 'before-captured';
    for (const group of groups)
      for (const file of group.files) {
        stop.signal.throwIfAborted();
        if (performance.now() >= deadline) throw new Error('CI_SUITE_DEADLINE');
        results.push(await runFile(group, file, manifest.limits, deadline, stop.signal));
      }
    if (!results.length || results.some((result) => result.status !== 'passed')) throw new Error('CI_REQUIRED_FILES_FAILED');
  } catch (error) {
    failure = error;
  } finally {
    process.removeListener('SIGINT', interrupted);
    process.removeListener('SIGTERM', interrupted);
    try {
      inputAttestation.after = await captureCiInputs({ manifest });
      assertCiInputsUnchanged(inputAttestation.before, inputAttestation.after);
      inputAttestation.status = 'unchanged';
    } catch (error) {
      inputAttestation.status = 'changed';
      inputAttestation.after ??= { captureError: error.message };
      failure = new AggregateError(failure ? [failure, error] : [error], 'CI_INPUTS_CHANGED');
    }
    const report = {
      version: 1,
      status: failure ? 'failed' : 'passed',
      inputAttestation,
      selectedGroups: groups.map((group) => group.id),
      expectedFiles: groups.reduce((sum, group) => sum + group.files.length, 0),
      executedFiles: results.length,
      manifest,
      results,
      error: failure?.message,
    };
    await writeFile(path.join(evidence.paths.artifacts, 'desktop-ci-results.json'), JSON.stringify(report, null, 2));
    await evidence.cleanup({ preserveArtifacts: true });
    console.log(`Desktop CI report: ${path.join(evidence.paths.artifacts, 'desktop-ci-results.json')}`);
  }
  if (failure) throw failure;
  return results;
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--list')
    console.log((await loadCiManifest()).groups.map((group) => `${group.id}: ${group.mode} (${group.files.length} files)`).join('\n'));
  else if (!args.length) await runCiContracts();
  else if (args[0] === '--groups' && args.length === 2) await runCiContracts({ groups: args[1].split(',') });
  else throw new Error('Usage: run-ci-contracts.mjs [--list | --groups group1,group2]');
}
