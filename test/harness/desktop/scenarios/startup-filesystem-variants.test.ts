import { expect, test } from 'bun:test';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareStartupFilesystemFault } from '../fixtures/datasets/startup-filesystem-faults.mjs';
import { makeStartupSkillsData } from '../fixtures/datasets/startup-skills';

test('startup counted small manifest stays exact and invalid large multipliers reject before generation', () => {
  const result = makeStartupSkillsData({ profile: 'small' });
  expect(result.manifest.totalFiles).toBe(100);
  expect(result.manifest.contentCharacters).toBe(64000);
  expect(result.manifest.profile).toBe('small');
  for (const largeMultiplier of [0, 1, 1.5, 5, NaN]) expect(() => makeStartupSkillsData({ profile: 'large', largeMultiplier })).toThrow('MULTIPLIER_INVALID');
});
test('stopped publication/missing/relocated fixtures preserve private backups and leave canonical DB untouched', async () => {
  for (const variant of ['missing-file', 'interrupted-publication', 'relocated-project-subtree']) {
    const root = await mkdtemp(path.join(tmpdir(), 'startup-fault-'));
    const skill = path.join(root, 'skills', 'projects', 'project-id', 'skill-name');
    await mkdir(skill, { recursive: true });
    await writeFile(path.join(skill, 'SKILL.md'), 'ORIGINAL');
    await writeFile(path.join(root, 'lilka.db'), 'DB_SENTINEL');
    try {
      const result = await prepareStartupFilesystemFault({ dataRoot: root, projectId: 'project-id', skillName: 'skill-name', variant });
      expect(result.canonicalDatabaseChanged).toBe(false);
      expect(result.liveBootstrapInterruptionObserved).toBe(false);
      expect(await readFile(path.join(root, 'lilka.db'), 'utf8')).toBe('DB_SENTINEL');
      const backup = path.join(root, result.stage ?? result.backup);
      expect((await lstat(backup)).isDirectory()).toBe(true);
      const original =
        variant === 'missing-file'
          ? path.join(backup, 'SKILL.md')
          : variant === 'interrupted-publication'
            ? path.join(backup, 'previous', 'SKILL.md')
            : path.join(backup, 'project', 'skill-name', 'SKILL.md');
      expect(await readFile(original, 'utf8')).toBe('ORIGINAL');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
test('startup fault refuses traversal and symlink escapes before moving any package', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'startup-guard-')),
    outside = await mkdtemp(path.join(tmpdir(), 'startup-outside-'));
  try {
    await writeFile(path.join(outside, 'SKILL.md'), 'OUTSIDE');
    await mkdir(path.join(root, 'skills', 'projects', 'project-id'), { recursive: true });
    await symlink(outside, path.join(root, 'skills', 'projects', 'project-id', 'skill-name'));
    await expect(prepareStartupFilesystemFault({ dataRoot: root, projectId: 'project-id', skillName: 'skill-name', variant: 'missing-file' })).rejects.toThrow(
      'SCOPE_ESCAPE',
    );
    await expect(prepareStartupFilesystemFault({ dataRoot: root, projectId: '../bad', skillName: 'skill-name', variant: 'missing-file' })).rejects.toThrow(
      'INPUT_INVALID',
    );
    expect(await readFile(path.join(outside, 'SKILL.md'), 'utf8')).toBe('OUTSIDE');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('warm diagnostics are persisted before unchanged-content rejection without an extra boot', async () => {
  const { readStartupObservation, captureStartupSeedDiagnostics } = await import('./startup-reopen.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'startup-diagnostic-'));
  const { Database } = await import('bun:sqlite');
  const databasePath = path.join(root, 'lilka.db');
  const db = new Database(databasePath);
  db.exec('CREATE TABLE skill_package_revision(skillId TEXT PRIMARY KEY,token TEXT NOT NULL)');
  db.query('INSERT INTO skill_package_revision VALUES (?,?)').run('fixture-id', 'revision-token');
  db.close();
  const snapshot = {
    available: true,
    bootId: 'boot-one',
    phases: [
      {
        phase: 'skill-materialization',
        active: 0,
        sqlInFlight: 0,
        fsInFlight: 0,
        instrumentationFailed: 0,
        countersSaturated: false,
        packagesFailed: 0,
        failed: 0,
        sqlFailed: 0,
        contentSelects: 1,
        fsContentReads: 1,
        fsContentWrites: 0,
        packagesRebuilt: 0,
      },
    ],
  };
  let calls = 0;
  const client = {
    skillRouter: {
      querySkillStartupDiagnostics: {
        query: async () => {
          calls++;
          return snapshot;
        },
      },
    },
  };
  let captured;
  try {
    await expect(
      readStartupObservation(client, {
        requireNoContent: true,
        onSnapshot: async (value) => {
          captured = value;
        },
      }),
    ).rejects.toThrow('STARTUP_UNCHANGED_MATERIALIZATION_READ_CONTENT');
    expect(captured).toEqual(snapshot);
    expect(calls).toBe(1);
    const { createHash } = await import('node:crypto');
    const directory = path.join(root, 'skills', 'projects', 'project', 'skill');
    const cache = path.join(root, 'skill-materialization-cache', createHash('sha256').update(directory).digest('hex') + '.json');
    await mkdir(path.dirname(cache), { recursive: true });
    const bytes = JSON.stringify({ version: 1, revision: 'package-hash', stats: 'PRIVATE_STATS_NOT_EXPOSED' });
    await writeFile(cache, bytes);
    const result = await captureStartupSeedDiagnostics({
      client,
      databasePath,
      dataRoot: root,
      projectId: 'project',
      ids: ['fixture-id'],
      dataset: { skills: [{ name: 'skill' }] },
    });
    expect(result.fixtures[0].revision.token).toBe('revision-token');
    expect(result.fixtures[0].cache.sourceRevisionPresent).toBe(false);
    expect(result.fixtures[0].cache.statsSha256).toHaveLength(64);
    expect(JSON.stringify(result)).not.toContain('PRIVATE_STATS_NOT_EXPOSED');
    expect(await readFile(cache, 'utf8')).toBe(bytes);
    expect(calls).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
