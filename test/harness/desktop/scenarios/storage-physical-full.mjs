import { createHash } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { crashJournal, readCrashSnapshot } from './crash-matrix.mjs';
import { assertImmutablePrefix, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
export async function physicalDatabaseState(databasePath) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const scalar = (pragma) => Object.values(db.query(pragma).get())[0];
    const sizes = {};
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        sizes[suffix || 'db'] = (await stat(databasePath + suffix)).size;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        sizes[suffix] = 0;
      }
    }
    return {
      sizes,
      journalMode: scalar('PRAGMA journal_mode'),
      pageCount: scalar('PRAGMA page_count'),
      freelistCount: scalar('PRAGMA freelist_count'),
      pageSize: scalar('PRAGMA page_size'),
    };
  } finally {
    db.close();
  }
}
export async function truncateOwnedWal(databasePath) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath);
  try {
    const result = db.query('PRAGMA wal_checkpoint(TRUNCATE)').get();
    if (result?.busy !== 0) throw Error('PHYSICAL_WAL_CHECKPOINT_BUSY');
    return result;
  } finally {
    db.close();
  }
}
export const PHYSICAL_PREFIX = 'PHYSICAL_FULL_CONFIRMED_PREFIX';
export function assertPhysicalFullProof(proof, conversationId) {
  if (
    proof?.code !== 'SQLITE_FULL' ||
    proof.conversationId !== conversationId ||
    typeof proof.lineDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(proof.lineDigest) ||
    !proof.observedAt ||
    (proof.errno !== undefined && proof.errno !== 13)
  )
    throw Error('PHYSICAL_FULL_NATIVE_SQL_CODE_NOT_PROVEN');
  return proof;
}
export function assertPhysicalFullCanonical(before, after) {
  assertImmutablePrefix(before, after);
  const journal = crashJournal(after),
    assistant = after.messages.filter((message) => message.role === 'assistant');
  if (
    !journal.text.startsWith(PHYSICAL_PREFIX) ||
    journal.text.includes('FORBIDDEN_PHYSICAL_FINAL') ||
    assistant.length !== 1 ||
    assistant[0].lifecycleStatus !== 'failed' ||
    messageText(assistant[0]) !== journal.text ||
    after.runs.length !== 1 ||
    after.runs[0].status !== 'error'
  )
    throw Error('PHYSICAL_FULL_CANONICAL_OR_PREFIX_NOT_RECOVERED');
  return { runId: after.runs[0].id, assistantId: assistant[0].id, confirmedBytes: Buffer.byteLength(journal.text), committedBatches: journal.identity.length };
}
const evidenceHash = (value) => createHash('sha256').update(value).digest('hex');
/** Metadata only: never retain model content or unbounded database diagnostics. */
export function physicalFullSnapshotEvidence(snapshot, before) {
  const messages = snapshot.messages ?? [],
    runs = snapshot.runs ?? [],
    batches = snapshot.batches ?? [],
    assistants = messages.filter((row) => row.role === 'assistant');
  const textEvidence = (value) => ({ bytes: Buffer.byteLength(value), sha256: evidenceHash(value) });
  let journal,
    journalError,
    immutablePrefix = false;
  try {
    journal = crashJournal(snapshot);
  } catch (error) {
    journalError = { name: error?.name ?? 'Error', messageSha256: evidenceHash(String(error?.message ?? error)) };
  }
  if (before)
    try {
      assertImmutablePrefix(before, snapshot);
      immutablePrefix = true;
    } catch {}
  const journalText = journal?.text;
  return {
    messageCount: messages.length,
    assistantCount: assistants.length,
    runCount: runs.length,
    batchCount: batches.length,
    assistants: assistants
      .slice(0, 8)
      .map((row) => ({ id: String(row.id).slice(0, 128), lifecycleStatus: String(row.lifecycleStatus).slice(0, 64), content: textEvidence(messageText(row)) })),
    runs: runs.slice(0, 8).map((row) => ({ id: String(row.id).slice(0, 128), status: String(row.status).slice(0, 64) })),
    batches: batches.slice(0, 64).map((row) => ({
      id: String(row.id).slice(0, 128),
      modelCallId: String(row.modelCallId).slice(0, 128),
      partIndexStart: row.partIndexStart,
      partIndexEnd: row.partIndexEnd,
      body: textEvidence(String(row.body ?? '')),
      declaredDigestValueHashSha256: evidenceHash(String(row.digest ?? '')),
    })),
    omitted: { assistants: Math.max(0, assistants.length - 8), runs: Math.max(0, runs.length - 8), batches: Math.max(0, batches.length - 64) },
    journal: journal ? { ...textEvidence(journal.text), committedBatches: journal.identity.length } : null,
    journalError,
    predicates: {
      immutablePrefix: before ? immutablePrefix : null,
      journalValid: !!journal,
      prefixConfirmed: journalText?.startsWith(PHYSICAL_PREFIX) ?? false,
      forbiddenFinalAbsent: journalText !== undefined && !journalText.includes('FORBIDDEN_PHYSICAL_FINAL'),
      oneAssistant: assistants.length === 1,
      assistantFailed: assistants.length === 1 && assistants[0].lifecycleStatus === 'failed',
      canonicalEqualsJournal: assistants.length === 1 && journalText !== undefined && messageText(assistants[0]) === journalText,
      oneRun: runs.length === 1,
      runError: runs.length === 1 && runs[0].status === 'error',
    },
  };
}
/** Genuine filesystem-backed FULL: only the DB is on the capped private volume.
 * No application injection, SQL trigger, foreign-connection PRAGMA or new model. */
export async function verifyStoragePhysicalFull(context, registerFixture, { storageErrorObserver } = {}) {
  const { page, client, environment, signal, diskPressure } = context,
    observer = storageErrorObserver ?? context.storageErrorObserver;
  if (typeof diskPressure?.fill !== 'function' || typeof observer?.mark !== 'function' || typeof observer?.waitForStorageFull !== 'function')
    throw Error('PHYSICAL_FULL_OWNED_DISK_AND_LOG_OBSERVER_REQUIRED');
  const report = { scenario: 'storage-physical-full', status: 'running', realProvider: false, realSqlite: true },
    save = () => writeFile(path.join(environment.paths.artifacts, 'storage-physical-full.json'), JSON.stringify(report, null, 2));
  const fixture = await startModelFixture({
    scenario: {
      id: 'genuine-physical-sqlite-full',
      turns: [
        {
          id: 'physical-write',
          expect: { model: 'fixture-model', stream: true, lastUserMessage: 'PHYSICAL_FULL_WRITE' },
          expectedOutcome: 'cancelled',
          chunks: [
            { text: PHYSICAL_PREFIX },
            { barrier: 'physical-prefix-held' },
            ...Array.from({ length: 384 }, (_, index) => ({ text: `PHYSICAL_${index}_` + 'x'.repeat(8192) })),
            { barrier: 'physical-forbidden-tail' },
            { text: 'FORBIDDEN_PHYSICAL_FINAL' },
          ],
        },
      ],
    },
  });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'physical-full');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture }),
    conversationId = seeded.http.conversationId;
  let held;
  try {
    await submitThroughUi(page, seeded.projectId, conversationId, 'PHYSICAL_FULL_WRITE');
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'physical-prefix-held');
    const before = await until(async () => {
      const snapshot = await readCrashSnapshot(environment.env.LILKA_DATABASE_PATH, conversationId);
      if (crashJournal(snapshot).text !== PHYSICAL_PREFIX) throw Error('PHYSICAL_PREFIX_NOT_DURABLE');
      return snapshot;
    }, signal);
    report.beforeDurablePrefix = physicalFullSnapshotEvidence(before);
    await save();
    report.preallocationBefore = await physicalDatabaseState(environment.env.LILKA_DATABASE_PATH);
    report.checkpoint = await until(() => truncateOwnedWal(environment.env.LILKA_DATABASE_PATH), signal, 10000);
    const afterCheckpoint = await readCrashSnapshot(environment.env.LILKA_DATABASE_PATH, conversationId);
    assertImmutablePrefix(before, afterCheckpoint);
    if (crashJournal(afterCheckpoint).text !== crashJournal(before).text) throw Error('PHYSICAL_CHECKPOINT_CHANGED_PREFIX');
    report.preallocationAfter = await physicalDatabaseState(environment.env.LILKA_DATABASE_PATH);
    held = await diskPressure.fill({ leaveFreeBytes: 1048576, signal });
    report.disk = held.proof;
    const after = await observer.mark();
    const nativeFailure = observer.waitForStorageFull({ conversationId, after, signal });
    void nativeFailure.catch(() => undefined);
    fixture.releaseBarrier('physical-prefix-held');
    const proof = await nativeFailure;
    // Release actual disk capacity immediately; persistence can then commit the
    // error and the confirmed journal prefix. Never wait for impossible DB writes
    // before returning the fixture-owned filler bytes.
    await held.release();
    held = undefined;
    report.native = assertPhysicalFullProof(proof, conversationId);
    await save();
    await fixture.waitForEvent((event) => event.type === 'cancelled' && event.turnId === 'physical-write');
    const canonical = await until(
      async () => {
        const snapshot = await readCrashSnapshot(environment.env.LILKA_DATABASE_PATH, conversationId);
        report.lastPolledSnapshot = physicalFullSnapshotEvidence(snapshot, before);
        report.lastPolledAt = new Date().toISOString();
        return assertPhysicalFullCanonical(before, snapshot);
      },
      signal,
      30000,
    );
    await page
      .getByText(/SQLITE_FULL|database or disk is full/i)
      .last()
      .waitFor({ state: 'visible', timeout: 20000 });
    fixture.assertComplete();
    if (fixture.events.filter((event) => event.type === 'accepted').length !== 1 || fixture.events.some((event) => event.type === 'unexpected'))
      throw Error('PHYSICAL_FULL_HIDDEN_REDISPATCH');
    for (let tick = 0; tick < 15; tick++) {
      signal?.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (fixture.events.filter((event) => event.type === 'accepted').length !== 1) throw Error('PHYSICAL_FULL_LATE_REDISPATCH');
    }
    report.status = 'passed';
    report.canonical = canonical;
    report.requests = 1;
    report.noPrivateFaultHook = true;
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  } finally {
    await held?.release();
  }
}
