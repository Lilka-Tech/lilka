import { afterEach, describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { harnessNativeCandidates } from '@/server/lilka/harness/domain/services/harness-native-filesystem';

describe('harnessNativeCandidates', () => {
  const previousPath = process.env.LILKA_HARNESS_FS_PATH;

  afterEach(() => {
    if (previousPath === undefined) delete process.env.LILKA_HARNESS_FS_PATH;
    else process.env.LILKA_HARNESS_FS_PATH = previousPath;
  });

  it('places LILKA_HARNESS_FS_PATH as the first candidate when set', () => {
    process.env.LILKA_HARNESS_FS_PATH = '/opt/lilka/custom/harness-fs.node';

    const candidates = harnessNativeCandidates('/usr/local/bin/bun', '/app/module', '/app/resources');

    expect(candidates[0]).toBe(resolve('/opt/lilka/custom/harness-fs.node'));
    expect(candidates[1]).toBe(resolve('/app/resources', 'runtime/native/harness-fs.node'));
  });

  it('falls back to default resolution order when LILKA_HARNESS_FS_PATH is unset or blank', () => {
    delete process.env.LILKA_HARNESS_FS_PATH;
    const unsetCandidates = harnessNativeCandidates('/usr/local/bin/bun', '/app/module', '/app/resources');
    expect(unsetCandidates[0]).toBe(resolve('/app/resources', 'runtime/native/harness-fs.node'));

    process.env.LILKA_HARNESS_FS_PATH = '   ';
    const blankCandidates = harnessNativeCandidates('/usr/local/bin/bun', '/app/module');
    expect(blankCandidates[0]).toBe(resolve('/usr/local/native/harness-fs.node'));
  });
});
