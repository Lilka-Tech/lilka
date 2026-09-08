import type { QueryRunner } from 'typeorm';

/** Internal SQL stage only. Caller must own a stopped-store lease, validate the
 * pinned schema and open the database through an authorized native boundary.
 * Does not open paths, commit, VACUUM or claim complete erasure. */
export async function forgetOperationalHistoricalVersion(
  db: Pick<QueryRunner, 'query' | 'isTransactionActive'>,
  target: { pageId: string; workspaceId: string; projectId: string; path: string; expectedBody: string },
): Promise<void> {
  const hex = /^[a-f0-9]{32}$/;
  if (
    !db.isTransactionActive ||
    !hex.test(target.pageId) ||
    !hex.test(target.workspaceId) ||
    !hex.test(target.projectId) ||
    !target.expectedBody ||
    target.expectedBody.length > 100_000 ||
    !target.path.endsWith('.md') ||
    target.path.length > 4096 ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    target.path.split('/').some((part) => !part || part === '.' || part === '..' || /[\\\x00-\x1f]/.test(part))
  ) {
    throw new Error('Invalid historical version cleanup');
  }
  const foreignKeys = await db.query('PRAGMA foreign_keys');
  if (foreignKeys[0]?.foreign_keys !== 1) throw new Error('Historical cleanup requires foreign key enforcement');
  const page = Buffer.from(target.pageId, 'hex'),
    workspace = Buffer.from(target.workspaceId, 'hex'),
    project = Buffer.from(target.projectId, 'hex');
  const selected = await db.query('SELECT id FROM pages WHERE id=? AND workspace_id=? AND project_id=? AND path=? AND body=? AND is_latest=0', [
    page,
    workspace,
    project,
    target.path,
    target.expectedBody,
  ]);
  if (selected.length !== 1) throw new Error('Historical version changed or unavailable');
  const proposals = await db.query('SELECT id FROM auto_improve_proposals WHERE applied_page_id=? OR target_latest_page_id_at_stage=? LIMIT 1', [page, page]);
  if (proposals.length) throw new Error('Historical version has unresolved proposal dependencies');
  // Non-FK audit references need explicit deletion. Foreign scoped references
  // are conflicts, never permission to erase another owner's audit records.
  const foreignAudit = await db.query('SELECT id FROM audit_log WHERE page_id=? AND (workspace_id IS NOT ? OR project_id IS NOT ?) LIMIT 1', [
    page,
    workspace,
    project,
  ]);
  if (foreignAudit.length) throw new Error('Historical version has unresolved audit ownership');
  await db.query('SAVEPOINT lilka_historical_version_cleanup');
  try {
    await db.query('DELETE FROM audit_log WHERE page_id=? AND workspace_id=? AND project_id=?', [page, workspace, project]);
    await db.query('DELETE FROM pages WHERE id=? AND workspace_id=? AND project_id=? AND path=? AND body=? AND is_latest=0', [
      page,
      workspace,
      project,
      target.path,
      target.expectedBody,
    ]);
    const changes = await db.query('SELECT changes() AS count');
    if (changes[0]?.count !== 1) throw new Error('Historical version deletion requires rollback');
    await db.query("INSERT INTO pages_fts(pages_fts) VALUES ('rebuild')");
    await db.query('RELEASE SAVEPOINT lilka_historical_version_cleanup');
  } catch (error) {
    // Restore this stage even if a caller catches the error and continues its
    // outer transaction. A failed rollback must still abort that transaction.
    try {
      await db.query('ROLLBACK TO SAVEPOINT lilka_historical_version_cleanup');
      await db.query('RELEASE SAVEPOINT lilka_historical_version_cleanup');
    } catch {
      throw new Error('Historical cleanup rollback failed; outer transaction must abort');
    }
    throw error;
  }
}
