import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertOriginalUpgradeRows, snapshotOriginalRows, verifyOriginalUpgrade } from '../../scenarios/upgrade-original.mjs';

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-upgrade-oracle-'));
  const file = path.join(root, 'lilka.db'),
    db = new Database(file);
  for (const table of ['message_entity', 'conversation_generation_run_entity', 'skill_entity', 'skill_file_entity']) {
    db.exec(`CREATE TABLE ${table}(id TEXT PRIMARY KEY,content TEXT);INSERT INTO ${table} VALUES('fixed-id','durable-original');`);
  }
  db.close();
  return {
    root,
    file,
    close: () => rm(root, { recursive: true, force: true }),
  };
}
test('old-column oracle accepts additive schema but preserves exact old IDs and data', async () => {
  const f = await fixture();
  try {
    const before = await snapshotOriginalRows(f.file, f.root);
    const db = new Database(f.file);
    db.exec('ALTER TABLE message_entity ADD COLUMN metadata TEXT');
    db.close();
    const after = await snapshotOriginalRows(f.file, f.root, before);
    expect(() => assertOriginalUpgradeRows(before, after)).not.toThrow();
    expect(after.message_entity.columns).toEqual(['id', 'content']);
  } finally {
    await f.close();
  }
});
test('old-column oracle rejects migration data loss and duplication', async () => {
  const f = await fixture();
  try {
    const before = await snapshotOriginalRows(f.file, f.root);
    const db = new Database(f.file);
    db.exec("UPDATE message_entity SET content='changed'");
    db.close();
    const after = await snapshotOriginalRows(f.file, f.root, before);
    expect(() => assertOriginalUpgradeRows(before, after)).toThrow('ROWS_CHANGED');
  } finally {
    await f.close();
  }
});
test('upgrade full-original claim requires runner verified reference before any API mutation', async () => {
  let calls = 0;
  await expect(
    verifyOriginalUpgrade(
      {
        client: {
          projectRouter: {
            createProject: {
              mutate() {
                calls++;
              },
            },
          },
        },
      },
      { upgradeBuild: { appPath: 'test', buildProof: {} } },
    ),
  ).rejects.toThrow('VERIFIED_ORIGINAL');
  expect(calls).toBe(0);
});
test('old-column oracle rejects an extra migrated identity', async () => {
  const f = await fixture();
  try {
    const before = await snapshotOriginalRows(f.file, f.root);
    const db = new Database(f.file);
    db.exec("INSERT INTO skill_entity VALUES('duplicate-id','durable-original')");
    db.close();
    expect(() => assertOriginalUpgradeRows(before, before)).not.toThrow();
    const after = await snapshotOriginalRows(f.file, f.root, before);
    expect(() => assertOriginalUpgradeRows(before, after)).toThrow('ROWS_CHANGED');
  } finally {
    await f.close();
  }
});
test('old-column oracle rejects removed legacy column rather than comparing a smaller projection', async () => {
  const f = await fixture();
  try {
    const before = await snapshotOriginalRows(f.file, f.root);
    const db = new Database(f.file);
    db.exec('ALTER TABLE message_entity DROP COLUMN content');
    db.close();
    await expect(snapshotOriginalRows(f.file, f.root, before)).rejects.toThrow('COLUMN_LOST');
  } finally {
    await f.close();
  }
});
