import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedSkillsViaApi } from '../fixtures/datasets/seed-api.ts';
import { makeStartupSkillsData } from '../fixtures/datasets/startup-skills.ts';
import { assertPrivateDatabase, readDiagnosticStorageOracle, readMigrationOracle } from '../fixtures/schemas/legacy-index-fixture.mjs';
import { messageText } from './quality-smoke.mjs';
import { readStartupMetadata } from './startup-reopen.mjs';

const TABLES = ['message_entity', 'conversation_generation_run_entity', 'skill_entity', 'skill_file_entity'];
const hash = (value) => createHash('sha256').update(value).digest('hex');
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
/** Old-column projection preserves exact identities/content without assuming that migrations add no columns. */
export async function snapshotOriginalRows(databasePath, dataRoot, previous) {
  await assertPrivateDatabase(databasePath, dataRoot);
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const out = {};
    let bytes = 0;
    db.exec('BEGIN');
    for (const table of TABLES) {
      const actual = db
        .query(`PRAGMA table_info(${quote(table)})`)
        .all()
        .map((row) => row.name);
      if (!actual.includes('id')) throw Error(`UPGRADE_ORIGINAL_TABLE_MISSING:${table}`);
      const columns = previous?.[table]?.columns ?? actual;
      if (columns.some((column) => !actual.includes(column))) throw Error(`UPGRADE_ORIGINAL_COLUMN_LOST:${table}`);
      const rows = [];
      for (const row of db.query(`SELECT ${columns.map(quote).join(',')} FROM ${quote(table)} ORDER BY id`).iterate()) {
        bytes += Buffer.byteLength(JSON.stringify(row));
        if (bytes > 32 * 1024 * 1024 || rows.length >= 10000) throw Error('UPGRADE_ORIGINAL_ORACLE_BUDGET');
        rows.push(row);
      }
      out[table] = { columns, rows, sha256: hash(JSON.stringify(rows)), count: rows.length };
    }
    db.exec('COMMIT');
    return out;
  } finally {
    db.close();
  }
}
function summarize(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).map(([name, table]) => [name, { count: table.count, sha256: table.sha256, columns: table.columns }]));
}
export function assertOriginalUpgradeRows(before, after) {
  for (const table of TABLES)
    if (before[table].sha256 !== after[table].sha256 || before[table].count !== after[table].count) throw Error(`UPGRADE_ORIGINAL_ROWS_CHANGED:${table}`);
}
/** Call only after the original bundle's real HTTP2+ACP2 normal-API/UI scenario completed. */
export async function verifyOriginalUpgrade(context, { upgradeBuild } = {}) {
  if (context.build?.immutableReference?.mode !== 'immutableReference') throw Error('UPGRADE_REQUIRES_VERIFIED_ORIGINAL_REFERENCE');
  if (!upgradeBuild?.appPath || !upgradeBuild?.buildProof) throw Error('UPGRADE_CURRENT_RECEIPT_REQUIRED');
  const { environment, signal, restartApp, mark = () => {} } = context;
  const databasePath = environment.env.LILKA_DATABASE_PATH,
    dataRoot = environment.paths.data;
  signal?.throwIfAborted();
  const workspace = path.join(environment.paths.workspaces, 'original-upgrade-skills');
  await mkdir(workspace, { recursive: true });
  const project = await context.client.projectRouter.createProject.mutate({
    name: `Original upgrade ${path.basename(environment.root)}`,
    localFolderPath: workspace,
  });
  const dataset = makeStartupSkillsData({ profile: 'small', seed: 'original-upgrade-skills-v1' });
  const ids = await seedSkillsViaApi({ client: context.client, projectId: project.id, skills: dataset.skills });
  const before = await snapshotOriginalRows(databasePath, dataRoot);
  const messages = before.message_entity.rows,
    assistants = messages.filter((row) => row.role === 'assistant'),
    users = messages.filter((row) => row.role === 'user');
  const conversations = [...new Set(messages.map((row) => row.conversationId).filter(Boolean))];
  if (
    assistants.length !== 4 ||
    users.length !== 4 ||
    conversations.length !== 2 ||
    assistants.some((row) => row.lifecycleStatus !== 'completed') ||
    before.conversation_generation_run_entity.rows.filter((row) => row.status === 'completed').length !== 4
  )
    throw Error('UPGRADE_REQUIRES_ORIGINAL_FOUR_DURABLE_TURNS');
  mark('SC35-original-full-database-snapshotted');
  const next = await restartApp({ upgradeBuild });
  signal?.throwIfAborted();
  const after = await snapshotOriginalRows(databasePath, dataRoot, before);
  assertOriginalUpgradeRows(before, after);
  const migration = await readMigrationOracle(databasePath, dataRoot);
  const diagnosticStorage = await readDiagnosticStorageOracle(databasePath, dataRoot);
  if (migration.indexes.some((index) => !index.present) || migration.migrations.length !== 2) throw Error('UPGRADE_CURRENT_ADDITIVE_MIGRATIONS_MISSING');
  const metadata = await readStartupMetadata(
    next.client,
    project.id,
    ids,
    Object.fromEntries(ids.map((id, index) => [id, dataset.skills[index].files.length])),
  );
  for (const conversationId of conversations) {
    const page = await next.client.messageRouter.queryConversationMessagesPage.query({ conversationId, limit: 100 });
    const expected = messages.filter((row) => row.conversationId === conversationId);
    if (page.messages.length !== expected.length) throw Error('UPGRADE_CURRENT_HISTORY_COUNT');
    for (const row of expected) {
      const current = page.messages.find((message) => message.id === row.id);
      if (!current || current.role !== row.role || messageText(current) !== messageText(row)) throw Error('UPGRADE_CURRENT_HISTORY_CHANGED');
    }
  }
  mark('SC35-original-to-current-data-api-validated');
  return {
    status: 'passed',
    scenarioIds: ['SC35'],
    kind: 'actual-original-bundle-full-private-database-upgrade',
    originalReferenceSha256: context.build.immutableReference.referenceSha256,
    originalSourceFingerprint: context.build.sourceFingerprint,
    currentSourceFingerprint: upgradeBuild.buildProof.sourceFingerprint,
    canonicalBefore: summarize(before),
    canonicalAfter: summarize(after),
    conversations,
    skills: { projectId: project.id, fixture: dataset.manifest, metadata },
    migrations: migration.indexes,
    migrationLedger: migration.migrations,
    diagnosticStorage,
    coverage: {
      actualOriginalBundleDatabase: true,
      normalApiSeed: true,
      originalFourTurns: true,
      samePrivateDatabase: true,
      synchronizeOverride: false,
      syntheticSchemaDowngrade: false,
      otherHistoricalVersions: false,
      productionEquivalentPerformance: false,
    },
  };
}
