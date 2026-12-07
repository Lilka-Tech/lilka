import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { until } from './local-campaign-utils.mjs';

/** Independent metadata oracle: checks exact IDs and cursor order, never just counts. */
export function assertCatalogScope(items, expectedIds, projectId) {
  const ids = items.map((item) => item.id),
    expected = [...expectedIds].sort();
  if (JSON.stringify(ids) !== JSON.stringify(expected) || new Set(ids).size !== ids.length) throw Error('CATALOG_SCOPE_IDS');
  for (const item of items)
    if (item.originProjectId !== projectId || item.scope !== 'project' || item.files !== undefined || item.content !== undefined || item.fileCount !== 3)
      throw Error('CATALOG_SCOPE_METADATA');
  return { ids, items: items.length };
}
export async function readCatalogPages(client, input) {
  const items = [],
    cursors = new Set();
  let cursor = null,
    pages = 0;
  do {
    if (++pages > 16) throw Error('CATALOG_SCOPE_PAGE_LIMIT');
    const response = await client.skillRouter.querySkillCatalog.query({ ...input, limit: 1, cursor });
    if (response.items.length > 1 || Buffer.byteLength(JSON.stringify(response)) > 65536) throw Error('CATALOG_SCOPE_PAGE_BUDGET');
    items.push(...response.items);
    cursor = response.nextCursor;
    if (cursor !== null) {
      if (typeof cursor !== 'string' || cursors.has(cursor) || cursor !== response.items.at(-1)?.id) throw Error('CATALOG_SCOPE_CURSOR');
      cursors.add(cursor);
    }
  } while (cursor !== null);
  return { items, pages };
}
/** Public mutations/queries + real catalog UI; scope is project filtering, not a fabricated ACL. */
export async function verifyCatalogScope({ client, page, environment, signal }) {
  const prefix = `scope-${randomUUID().slice(0, 8)}`,
    projects = [],
    records = [];
  for (let p = 0; p < 2; p++) {
    const workspace = path.join(environment.paths.workspaces, `${prefix}-${p}`);
    await mkdir(workspace, { recursive: true });
    const project = await client.projectRouter.createProject.mutate({ name: `${prefix}-project-${p}`, localFolderPath: workspace });
    projects.push(project.id);
    for (let n = 0; n < 2; n++) {
      const name = `${prefix}-${p}-${n}`,
        files = [
          { path: 'SKILL.md', content: `---\nname: ${name}\ndescription: Scoped catalog fixture\n---\n\n# ${name}\n` },
          { path: 'references/private.txt', content: `${prefix}-CONTENT-${p}-${n}` },
          { path: 'manifest.json', content: JSON.stringify({ name, description: `${prefix} scoped metadata`, scripts: [] }, null, 2) },
        ];
      const skill = await client.skillRouter.createSkill.mutate({ projectId: project.id, name, description: `${prefix} scoped metadata`, files });
      records.push({ id: skill.id, name, projectId: project.id, files });
    }
  }
  const scopes = [];
  for (const projectId of projects) {
    const selected = records.filter((row) => row.projectId === projectId),
      result = await readCatalogPages(client, { projectId, includeGlobal: false, search: prefix });
    scopes.push({
      ...assertCatalogScope(
        result.items,
        selected.map((row) => row.id),
        projectId,
      ),
      projectId,
      pages: result.pages,
    });
    for (const row of selected) {
      const detail = await client.skillRouter.querySkillById.query({ id: row.id });
      if (
        detail?.originProjectId !== projectId ||
        JSON.stringify(detail.files?.map(({ path, content }) => ({ path, content })).sort((a, b) => a.path.localeCompare(b.path))) !==
          JSON.stringify([...row.files].sort((a, b) => a.path.localeCompare(b.path)))
      )
        throw Error('CATALOG_SCOPE_DETAIL');
    }
  }
  const foreign = await readCatalogPages(client, { projectId: randomUUID(), includeGlobal: false, search: prefix });
  assertCatalogScope(foreign.items, [], projects[0]);
  await writeFile(
    path.join(environment.paths.artifacts, 'catalog-scope-setup.json'),
    JSON.stringify(
      { stage: 'public-api-scope-and-detail-oracles-passed', projects, scopes, fixtureIds: records.map((row) => row.id), foreignItems: foreign.items.length },
      null,
      2,
    ),
  );
  // The fixture seeds through a separate public API client; reload the normal UI
  // so its previously cached project inventory observes those new projects.
  await page.evaluate(() => {
    location.hash = '#/console/intelligence/catalog';
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const catalog = page.getByRole('region', { name: /^(Intelligence catalog|Catálogo de inteligência|Catálogo de inteligencia)$/i });
  await catalog.waitFor({ state: 'visible' });
  await catalog.locator('input').fill(prefix);
  for (const row of records) await catalog.getByRole('button', { name: row.name, exact: true }).waitFor({ state: 'visible' });
  const victim = records[0];
  await client.skillRouter.deleteSkill.mutate({ id: victim.id });
  const after = await readCatalogPages(client, { projectId: victim.projectId, includeGlobal: false, search: prefix });
  assertCatalogScope(
    after.items,
    records.filter((row) => row.projectId === victim.projectId && row.id !== victim.id).map((row) => row.id),
    victim.projectId,
  );
  // Normal refresh control invalidates the catalog; no client cache mutation seam.
  await page.getByRole('button', { name: /^(First skills page|Primeira página de skills|Primera página de skills)$/i }).click();
  await until(async () => {
    if (await catalog.getByRole('button', { name: victim.name, exact: true }).count()) throw Error('CATALOG_DELETED_ITEM_RETAINED');
    for (const row of records.slice(1))
      if ((await catalog.getByRole('button', { name: row.name, exact: true }).count()) !== 1) throw Error('CATALOG_UNRELATED_ITEM_LOST');
    return true;
  }, signal);
  const report = {
    status: 'passed',
    scenario: 'catalog-scope',
    scopes,
    foreignItems: 0,
    deletedItemAbsent: true,
    unrelatedUiItems: 3,
    detailFilesVerified: 12,
    contentSha256: createHash('sha256')
      .update(JSON.stringify(records.map((row) => row.files)))
      .digest('hex'),
    boundary: 'public project-filtered metadata and global catalog UI; no grant/revoke ACL is provided by this contract',
    realModels: false,
    realAcps: false,
  };
  await writeFile(path.join(environment.paths.artifacts, 'catalog-scope.json'), JSON.stringify(report, null, 2));
  return report;
}
