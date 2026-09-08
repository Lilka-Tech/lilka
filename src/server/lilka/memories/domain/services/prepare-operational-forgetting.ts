import { verifyOperationalMaintenanceSchema } from './operational-maintenance-schema';
import { openOperationalSqliteSnapshot } from './operational-sqlite-snapshot';
import { forgetOperationalHistoricalVersion } from './operational-version-forgetting';

/** Pure store transformation: no filesystem publication or erasure claim. */
export async function prepareOperationalForgetting(
  bytes: Buffer,
  request: { ownerId: string; path: string; expectedBody: string },
  authorize: () => Promise<void>,
) {
  const target = { ...request };
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(target.ownerId) ||
    !target.expectedBody ||
    target.expectedBody.length > 100_000 ||
    target.path.length > 4096 ||
    !target.path.endsWith('.md') ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    target.path.split('/').some((part) => !part || part === '.' || part === '..' || /[\\\x00-\x1f]/.test(part))
  ) {
    throw new Error('Invalid operational forgetting target');
  }
  await authorize();
  const db = openOperationalSqliteSnapshot(bytes);
  let transaction = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transaction = true;
    const runner = {
      isTransactionActive: true,
      query: async (sql: string, args: any[] = []) => {
        await authorize();
        return db.query(sql).all(...args);
      },
    };
    await verifyOperationalMaintenanceSchema(runner as any);
    const rows = (await runner.query(
      `SELECT lower(hex(p.id)) AS pageId,lower(hex(p.workspace_id)) AS workspaceId,
      lower(hex(p.project_id)) AS projectId FROM pages p
      JOIN workspaces w ON w.id=p.workspace_id JOIN projects r ON r.id=p.project_id AND r.workspace_id=p.workspace_id
      WHERE w.name='lilka' AND r.name=? AND p.path=? AND p.body=? AND p.is_latest=0 ORDER BY p.id LIMIT 129`,
      [target.ownerId, target.path, target.expectedBody],
    )) as Array<{ pageId: string; workspaceId: string; projectId: string }>;
    if (rows.length > 128) throw new Error('Historical cleanup version budget exceeded');
    for (const row of rows) await forgetOperationalHistoricalVersion(runner as any, { ...row, path: target.path, expectedBody: target.expectedBody });
    await authorize();
    db.exec('COMMIT');
    transaction = false;
    if (!rows.length) return { replacement: Buffer.from(bytes), removedPageIds: [] as string[] };
    db.exec('VACUUM');
    if (db.query('PRAGMA foreign_key_check').all().length) throw new Error('Prepared operational snapshot has invalid references');
    const replacement = db.serialize();
    const verified = openOperationalSqliteSnapshot(replacement);
    verified.close();
    await authorize();
    return { replacement, removedPageIds: rows.map((row) => row.pageId) };
  } finally {
    try {
      if (transaction) db.exec('ROLLBACK');
    } finally {
      db.close();
    }
  }
}
