import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

const sha = (x) => createHash('sha256').update(x).digest('hex');
async function until(read, signal, ms = 20000) {
  const end = performance.now() + ms;
  let last;
  while (performance.now() < end) {
    signal?.throwIfAborted();
    try {
      return await read();
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw last ?? Error('SC04_DEADLINE');
}
export async function readMemoryScopeSnapshot(databasePath, scopes) {
  if (!Array.isArray(scopes) || scopes.length < 1 || scopes.length > 4 || scopes.some((x) => typeof x !== 'string' || x.length > 160))
    throw Error('SC04_SCOPE_BUDGET');
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  db.exec('BEGIN');
  try {
    const result = {};
    for (const scope of scopes) {
      const rows = db.query('SELECT scope,path,id,revision,deleted,payload FROM native_memories WHERE scope=? ORDER BY path LIMIT 17').all(scope);
      const outbox = db.query('SELECT scope,path,revision FROM native_memory_outbox WHERE scope=? ORDER BY path LIMIT 17').all(scope);
      const projection = db
        .query('SELECT scope,root,path,base,conflict,error FROM native_memory_projection WHERE scope=? ORDER BY root,path LIMIT 33')
        .all(scope);
      if (rows.length > 16 || outbox.length > 16 || projection.length > 32 || Buffer.byteLength(JSON.stringify({ rows, outbox, projection })) > 262144)
        throw Error('SC04_INVENTORY_BUDGET');
      result[scope] = { rows, outbox, projection };
    }
    return result;
  } finally {
    db.exec('ROLLBACK');
    db.close();
  }
}
export function assertMemoryScopeConverged(snapshot, { scope, id, body, outboxEmpty = true }) {
  const state = snapshot[scope],
    row = state?.rows.find((x) => x.id === id);
  if (!row || row.scope !== scope || JSON.parse(row.payload).body !== body || row.deleted !== 0) throw Error('SC04_SCOPE_OR_CANONICAL_MISMATCH');
  if (outboxEmpty && state.outbox.length) throw Error('SC04_OUTBOX_NOT_DRAINED');
  if (state.projection.some((x) => x.conflict || x.error)) throw Error('SC04_PROJECTION_CONFLICT');
  return row;
}
export function assertMemoryNoop(before, after) {
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('SC04_NOOP_CHANGED_CANONICAL_OR_CHECKPOINT');
  return true;
}
async function privateFile(root, file) {
  const r = await realpath(root),
    f = await realpath(file),
    rel = path.relative(r, f),
    s = await lstat(file);
  if (s.size > 262144 || !s.isFile() || s.isSymbolicLink() || !rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
    throw Error('SC04_PRIVATE_FILE_REQUIRED');
  return { sha256: sha(await readFile(file)), bytes: s.size, mtimeMs: s.mtimeMs };
}
/** SC04: public API writes, actual owned restart and missed-event edits while backend is dead. */
export async function verifyMemoryLifecycle(context) {
  let { client, page } = context;
  const { environment, signal, restartApp, mark = () => {} } = context;
  if (typeof restartApp !== 'function') throw Error('SC04_RESTART_REQUIRED');
  const report = {
    scenario: 'SC04',
    status: 'running',
    steps: [],
    coverage: {
      publicApi: true,
      realUi: true,
      fileSqlite: true,
      realOwnedSigkill: true,
      sourceSeam: false,
      memoryStageInvokesModels: false,
      oneReconcilePerCycleMeasured: false,
      queryWriteCountsMeasured: false,
      focusDeliveryAsserted: false,
    },
  };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'memory-lifecycle.json'), JSON.stringify(report, null, 2));
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  try {
    const projects = [];
    for (const kind of ['shared', 'disabled']) {
      const workspace = path.join(environment.paths.workspaces, `sc04-${kind}`);
      await mkdir(workspace, { recursive: true });
      const project = await client.projectRouter.createProject.mutate({ name: `SC04 ${kind} ${environment.runId}`, localFolderPath: workspace });
      projects.push({ ...project, workspace });
    }
    await client.harnessRouter.setSharing.mutate({ projectId: projects[0].id, enabled: true });
    const targets = [{ scopeType: 'user' }, { scopeType: 'project', projectId: projects[0].id }, { scopeType: 'project', projectId: projects[1].id }];
    const records = [];
    for (let i = 0; i < targets.length; i++) {
      const body = `SC04_SCOPE_${i}_π🙂`;
      const record = await client.memoryRouter.writeMemory.mutate({
        ...targets[i],
        path: `notes/sc04-${environment.runId}.md`,
        body,
        title: `SC04 ${i}`,
        expectedRevision: 0,
        requestKey: `sc04-seed-${i}`,
      });
      records.push({ ...record, body });
    }
    const { Database } = await import('bun:sqlite');
    const db = new Database(databasePath, { readonly: true });
    let scopes;
    try {
      scopes = records.map((record) => {
        const row = db.query('SELECT scope FROM native_memories WHERE id=? LIMIT 2').all(record.id);
        if (row.length !== 1) throw Error('SC04_RECORD_SCOPE_AMBIGUOUS');
        return row[0].scope;
      });
    } finally {
      db.close();
    }
    if (!scopes[0].startsWith('user:') || scopes[1] !== `project:${projects[0].id}` || scopes[2] !== `project:${projects[1].id}`)
      throw Error('SC04_SCOPE_IDENTITY');
    const statuses = await Promise.all(targets.map((target) => client.memoryRouter.memorySyncStatus.query(target)));
    if (!statuses[0].enabled || !statuses[1].enabled || statuses[2].enabled || statuses[2].root !== null) throw Error('SC04_SHARING_SCOPE_CONTRACT');
    const initial = await until(async () => {
      const state = await readMemoryScopeSnapshot(databasePath, scopes);
      records.forEach((record, i) => assertMemoryScopeConverged(state, { scope: scopes[i], id: record.id, body: record.body, outboxEmpty: i !== 2 }));
      return state;
    }, signal);
    report.scopes = scopes;
    report.initial = initial;
    await save();
    let rejected = false,
      principalRejected = false;
    try {
      await client.memoryRouter.writeMemory.mutate({
        scopeType: 'user',
        expectedPrincipal: `foreign-${randomUUID()}`,
        path: 'notes/forbidden.md',
        body: 'FORBIDDEN',
        expectedRevision: 0,
      });
    } catch (error) {
      principalRejected = true;
      const code = error?.data?.code ?? error?.shape?.data?.code;
      rejected = code === 'INTERNAL_SERVER_ERROR' && String(error.message).includes('Active memory account changed; refresh before editing private memories');
      report.principalRejection = { code: code ?? null, message: String(error.message).slice(0, 256) };
    }
    if (!principalRejected) throw Error('SC04_FOREIGN_PRINCIPAL_ACCEPTED');
    if (!rejected) throw Error('SC04_FOREIGN_PRINCIPAL_UNEXPECTED_REJECTION');
    assertMemoryNoop(initial, await readMemoryScopeSnapshot(databasePath, scopes));
    const crashRecord = await client.memoryRouter.writeMemory.mutate({
      ...targets[1],
      path: `notes/sc04-crash-${environment.runId}.md`,
      body: 'SC04_OUTBOX_COMMITTED_BEFORE_KILL',
      expectedRevision: 0,
      requestKey: 'sc04-crash',
    });
    const pending = await readMemoryScopeSnapshot(databasePath, scopes);
    report.pendingBeforeKill = pending;
    await save();
    if (!pending[scopes[1]].outbox.some((x) => x.path === crashRecord.path && x.revision === crashRecord.revision))
      throw Error('SC04_PENDING_OUTBOX_CRASH_WINDOW_MISSED');
    ({ page, client } = await restartApp({ termination: 'kill-owned' }));
    const recovered = await until(async () => {
      const state = await readMemoryScopeSnapshot(databasePath, scopes);
      assertMemoryScopeConverged(state, { scope: scopes[1], id: crashRecord.id, body: crashRecord.body });
      return state;
    }, signal);
    report.steps.push({ kind: 'actual-sigkill-outbox-recovery', stableId: crashRecord.id, snapshot: recovered });
    await save();
    const file = path.join(statuses[1].root, records[1].path),
      externalBody = 'SC04_LOST_EVENT_EXTERNAL_π🙂';
    let stoppedProof;
    ({ page, client } = await restartApp({
      fixtureId: 'sc04-external-memory-edit-while-owned-stopped',
      prepareStoppedDatabase: async () => {
        const before = await privateFile(environment.root, file),
          text = await readFile(file, 'utf8'),
          boundary = text.indexOf(' -->\n');
        if (boundary < 0) throw Error('SC04_DOCUMENT_METADATA_MISSING');
        await writeFile(file, text.slice(0, boundary + 5) + externalBody);
        stoppedProof = { before, after: await privateFile(environment.root, file), eventDeliveryImpossibleToStoppedBackend: true };
        return { kind: 'private-external-memory-change', file: path.relative(environment.root, file), ...stoppedProof };
      },
    }));
    const imported = await until(async () => {
      const state = await readMemoryScopeSnapshot(databasePath, scopes);
      assertMemoryScopeConverged(state, { scope: scopes[1], id: records[1].id, body: externalBody });
      assertMemoryScopeConverged(state, { scope: scopes[0], id: records[0].id, body: records[0].body });
      assertMemoryScopeConverged(state, { scope: scopes[2], id: records[2].id, body: records[2].body, outboxEmpty: false });
      if (state[scopes[2]].projection.length) throw Error('SC04_DISABLED_SCOPE_PROJECTED');
      return state;
    }, signal);
    report.steps.push({ kind: 'missed-runtime-event-recovered-on-boot', stoppedProof, snapshot: imported });
    await save();
    const url = page.url();
    await page.goto('about:blank');
    await new Promise((r) => setTimeout(r, 5500));
    await page.goto(url);
    await page.bringToFront();
    const focus = await page.evaluate(() => ({ visibilityState: document.visibilityState, hasFocus: document.hasFocus() }));
    if (focus.visibilityState !== 'visible') throw Error('SC04_RETURN_NOT_VISIBLE');
    const beforeNoop = await readMemoryScopeSnapshot(databasePath, scopes),
      fileBefore = await privateFile(environment.root, file);
    await new Promise((r) => setTimeout(r, 11000));
    signal?.throwIfAborted();
    const afterNoop = await readMemoryScopeSnapshot(databasePath, scopes),
      fileAfter = await privateFile(environment.root, file);
    assertMemoryNoop(beforeNoop, afterNoop);
    if (JSON.stringify(fileBefore) !== JSON.stringify(fileAfter)) throw Error('SC04_NOOP_REWROTE_FILE');
    report.steps.push({
      kind: 'idle-return-and-periodic-noop',
      focus,
      observationMs: 11000,
      snapshot: afterNoop,
      file: fileAfter,
      scope: 'state/file-noop across two5s safety intervals; exact query/reconcile counts not instrumented',
    });
    report.status = 'passed';
    await save();
    mark('SC04-memory-lifecycle-validated');
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = String(error.message).slice(0, 1024);
    await save();
    throw error;
  }
}
