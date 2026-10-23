import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadCiManifest, runCiContracts, testCounts } from '../runner/run-ci-contracts.mjs';

test('desktop CI inventories existing files once and requires explicit host contract reasons', async () => {
  const manifest = await loadCiManifest();
  const files = manifest.groups.flatMap((group: any) => group.files);
  expect(files.length).toBeGreaterThan(60);
  expect(new Set(files).size).toBe(files.length);
  expect(manifest.groups.filter((group: any) => group.mode === 'host-macos').every((group: any) => Boolean(group.hostReason))).toBe(true);
  expect(files).toContain('test/unit/server/lilka/modules/messages/domain/services/conversation-orphan-prefix-recovery.test.ts');
});
test('desktop CI fails closed on empty/missing/duplicate files and unknown selected groups', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const manifest = await loadCiManifest();
  const file = path.join(process.env.LILKA_DATA_DIR, 'invalid-ci-manifest.json');
  await writeFile(file, JSON.stringify({ ...manifest, groups: [] }));
  await expect(loadCiManifest(file)).rejects.toThrow('CI_MANIFEST_INVALID');
  const group = manifest.groups[0];
  await writeFile(file, JSON.stringify({ ...manifest, groups: [{ ...group, files: [group.files[0], group.files[0]] }] }));
  await expect(loadCiManifest(file)).rejects.toThrow('CI_FILE_INVALID');
  await writeFile(file, JSON.stringify({ ...manifest, groups: [{ ...group, files: ['test/does-not-exist.test.ts'] }] }));
  await expect(loadCiManifest(file)).rejects.toThrow();
  await expect(runCiContracts({ groups: ['unknown-required-group'] })).rejects.toThrow('CI_GROUP_SELECTION_INVALID');
});
test('desktop CI never interprets zero tests, skips only, or missing summaries as green', () => {
  expect(testCounts('0 pass\n0 fail\n4 skip').passed).toBe(0);
  expect(testCounts('4 skip').failed).toBeNull();
  expect(testCounts('\x1b[32m3 pass\x1b[0m\n 0 fail')).toEqual({ passed: 3, failed: 0 });
  expect(testCounts('2 pass\n1 fail')).toEqual({ passed: 2, failed: 1 });
});

test('nested H01 environments inherit only canonical Node and keep writes under the private parent', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR || !process.env.TMPDIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const { createHarnessEnvironment } = await import('../runner/environment.mjs');
  const { realpath, stat } = await import('node:fs/promises');
  const nested = await createHarnessEnvironment({ parent: { ...process.env, PATH: '/usr/bin:/bin', OPENAI_API_KEY: 'must-not-inherit' } });
  try {
    expect(nested.env.LILKA_HARNESS_NODE_PATH).toBe(await realpath(process.env.LILKA_HARNESS_NODE_PATH!));
    expect((await stat(nested.env.LILKA_HARNESS_NODE_PATH)).isFile()).toBe(true);
    expect(nested.env.OPENAI_API_KEY).toBeUndefined();
    expect(nested.root.startsWith((await realpath(process.env.TMPDIR)) + path.sep)).toBe(true);
  } finally {
    await nested.cleanup();
  }
});

test('CI input attestation rejects changes and missing files during a suite using only a private tiny git repository', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const { execFileSync } = await import('node:child_process');
  const { mkdir, mkdtemp, rm } = await import('node:fs/promises');
  const { captureCiInputs, assertCiInputsUnchanged } = await import('../runner/run-ci-contracts.mjs');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'ci-attestation-'));
  try {
    execFileSync('/usr/bin/git', ['init', '--quiet', root]);
    await mkdir(path.join(root, 'src'));
    await mkdir(path.join(root, 'test'));
    await writeFile(path.join(root, 'src/main.ts'), 'original source');
    const removedSupport = path.join(root, 'test/removed-support.ts');
    await writeFile(removedSupport, 'tracked obsolete support');
    execFileSync('/usr/bin/git', ['add', 'test/removed-support.ts'], { cwd: root });
    await rm(removedSupport);
    await writeFile(path.join(root, 'test/a.test.ts'), 'original test');
    await writeFile(path.join(root, 'test/b.test.ts'), 'unselected registered test');
    const manifest = {
        groups: [
          { id: 'selected', files: ['test/a.test.ts'] },
          { id: 'unselected', files: ['test/b.test.ts'] },
        ],
      },
      file = path.join(root, 'manifest.json');
    await writeFile(file, JSON.stringify(manifest));
    const capture = () => captureCiInputs({ workspaceRoot: root, manifestFile: file, manifest });
    const before = await capture();
    expect(before.supportFiles.find((entry: any) => entry.path === 'test/removed-support.ts')?.state).toBe('deleted');
    expect(before.errors).toHaveLength(0);
    expect(before.files).toHaveLength(2);
    expect(() => assertCiInputsUnchanged(before, before)).not.toThrow();
    await writeFile(path.join(root, 'src/main.ts'), 'changed source');
    const sourceChanged = await capture();
    expect(sourceChanged.sourceFingerprint).not.toBe(before.sourceFingerprint);
    expect(() => assertCiInputsUnchanged(before, sourceChanged)).toThrow('CI_INPUTS_CHANGED');
    await writeFile(path.join(root, 'src/main.ts'), 'original source');
    await writeFile(path.join(root, 'test/b.test.ts'), 'changed unselected test');
    expect(() => assertCiInputsUnchanged(before, before)).not.toThrow();
    const testChanged = await capture();
    expect(() => assertCiInputsUnchanged(before, testChanged)).toThrow('CI_INPUTS_CHANGED');
    await writeFile(path.join(root, 'test/b.test.ts'), 'unselected registered test');
    await writeFile(file, JSON.stringify({ ...manifest, note: 'changed' }));
    const manifestChanged = await capture();
    expect(() => assertCiInputsUnchanged(before, manifestChanged)).toThrow('CI_INPUTS_CHANGED');
    await writeFile(file, JSON.stringify(manifest));
    await writeFile(path.join(root, 'test/fixture-helper.ts'), 'new unregistered dependency');
    const helperAdded = await capture();
    expect(() => assertCiInputsUnchanged(before, helperAdded)).toThrow('CI_INPUTS_CHANGED');
    await rm(path.join(root, 'test/fixture-helper.ts'));
    await writeFile(path.join(root, 'tsconfig.json'), '{"compilerOptions":{}}');
    const compilerChanged = await capture();
    expect(() => assertCiInputsUnchanged(before, compilerChanged)).toThrow('CI_INPUTS_CHANGED');
    await rm(path.join(root, 'tsconfig.json'));
    const restored = await capture();
    expect(() => assertCiInputsUnchanged(before, restored)).not.toThrow();
    await writeFile(removedSupport, 'unexpected restoration');
    const supportRestored = await capture();
    expect(() => assertCiInputsUnchanged(before, supportRestored)).toThrow('CI_INPUTS_CHANGED');
    await rm(removedSupport);
    await rm(path.join(root, 'test/a.test.ts'));
    const missing = await capture();
    expect(missing.files.find((entry: any) => entry.path === 'test/a.test.ts')?.sha256).toBeNull();
    expect(missing.errors.some((entry: any) => entry.input === 'test/a.test.ts')).toBe(true);
    expect(() => assertCiInputsUnchanged(before, missing)).toThrow('CI_INPUTS_CHANGED');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
