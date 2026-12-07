import { describe, expect, test } from 'bun:test';
import { parseQualitySmokeArguments, runQualitySmoke } from '../../runner/quality-smoke-cli.mjs';

describe('dedicated quality CLI campaigns', () => {
  const base = ['/private/fixture/Lilka.app', '/private/fixture/receipt.json'];
  test('accepts dedicated workflow, Router and explicit crash matrix', () => {
    for (const mode of ['--workflow', '--router', '--crash-matrix', '--bounded-replay', '--storage-quota', '--dialogue-interruptions']) {
      expect(parseQualitySmokeArguments([...base, '--outer-seatbelt-only', mode]).modes).toEqual(['--outer-seatbelt-only', mode]);
    }
    expect(parseQualitySmokeArguments([...base, '--router']).modes).toEqual(['--router']);
  });
  test('strict loopback composes with dedicated modes and keeps duplicate rejection', () => {
    expect(parseQualitySmokeArguments([...base, '--outer-seatbelt-only', '--strict-loopback', '--bounded-replay']).modes).toEqual([
      '--outer-seatbelt-only',
      '--strict-loopback',
      '--bounded-replay',
    ]);
    expect(() => parseQualitySmokeArguments([...base, '--strict-loopback', '--strict-loopback'])).toThrow();
  });
  test('rejects mixed campaigns, duplicates, missing sandbox and malformed arguments', () => {
    for (const modes of [
      ['--workflow', '--router'],
      ['--dialogue-interruptions'],
      ['--dialogue-interruptions', '--outer-seatbelt-only', '--dialogue'],
      ['--storage-quota', '--team'],
      ['--bounded-replay', '--reconnect'],
      ['--router', '--team'],
      ['--workflow', '--reconnect'],
      ['--crash-matrix'],
      ['--crash-matrix', '--outer-seatbelt-only', '--idle-resources'],
      ['--router', '--router'],
      ['--router=1'],
      ['--immutable-reference='],
      ['--upgrade-build='],
      ['--two-teams'],
      ['--fanout=4', '--fanout=16'],
      ['--crash-matrix', '--outer-seatbelt-only', '--upgrade-build=/tmp/receipt'],
    ])
      expect(() => parseQualitySmokeArguments([...base, ...modes])).toThrow();
    expect(() => parseQualitySmokeArguments([])).toThrow();
  });
  test('programmatic calls reject before creating environment', async () => {
    let created = 0;
    const dependencies = {
      createEnvironment: async () => {
        created++;
        throw new Error('must not launch');
      },
    };
    for (const options of [
      { router: true, reconnect: true },
      { dialogueInterruptions: true },
      { dialogueInterruptions: true, outerSeatbeltOnly: true, dialogue: true },
      { storageQuota: true, dialogue: true },
      { workflow: true, router: true },
      { crashMatrix: true },
      { crashMatrix: true, outerSeatbeltOnly: true, upgradeBuild: {} },
    ]) {
      await expect(runQualitySmoke({ appPath: base[0], buildProof: {}, dependencies, ...options })).rejects.toThrow();
    }
    expect(created).toBe(0);
  });
});
