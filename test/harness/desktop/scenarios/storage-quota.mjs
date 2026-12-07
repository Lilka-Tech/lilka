import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { crashJournal, readCrashSnapshot } from './crash-matrix.mjs';
import { messageText } from './quality-smoke.mjs';
import { assertGenerationResourceDiagnostics } from './resource-diagnostics.mjs';
export const QUOTA_PREFIX = 'SC19_CONFIRMED_PREFIX';
export function assertQuotaTerminal({ snapshot, error, resources, events }) {
  assertGenerationResourceDiagnostics(resources);
  if (
    snapshot.runs.length !== 1 ||
    snapshot.runs[0].status !== 'error' ||
    snapshot.runs[0].errorCode !== 'internal_error' ||
    !String(error).includes('DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED')
  )
    throw Error('SC19_QUOTA_NOT_EXPLICIT_TERMINAL');
  const journal = crashJournal(snapshot);
  if (!journal.text.startsWith(QUOTA_PREFIX)) throw Error('SC19_CONFIRMED_PREFIX_LOST');
  const assistants = snapshot.messages.filter((row) => row.role === 'assistant');
  if (assistants.length !== 1 || assistants[0].lifecycleStatus !== 'failed' || messageText(assistants[0]) !== journal.text)
    throw Error('SC19_CANONICAL_FAILED_PREFIX_MISMATCH');
  if (events.filter((event) => event.type === 'accepted').length !== 1 || events.some((event) => event.type === 'unexpected'))
    throw Error('SC19_QUOTA_HIDDEN_REDISPATCH');
  return {
    runId: snapshot.runs[0].id,
    assistantId: assistants[0].id,
    confirmedCharacters: journal.text.length,
    committedBatches: journal.identity,
    errorCode: 'internal_error',
    noRedispatch: true,
    storage: resources.storage,
  };
}
export function quotaFailureDiagnostic(snapshot) {
  const digest = (text) => createHash('sha256').update(text).digest('hex');
  const info = (text) => ({ characters: text.length, codePoints: [...text].length, utf8Bytes: Buffer.byteLength(text), sha256: digest(text) });
  const diagnostic = {
    runs: snapshot.runs,
    messages: snapshot.messages.map((row) => ({
      id: row.id,
      role: row.role,
      generationRunId: row.generationRunId,
      lifecycleStatus: row.lifecycleStatus,
      ...info(messageText(row)),
      prefix: messageText(row).slice(0, 128),
    })),
    batches: snapshot.batches.map((row) => ({
      id: row.id,
      modelCallId: row.modelCallId,
      partIndexStart: row.partIndexStart,
      partIndexEnd: row.partIndexEnd,
      storedDigest: row.digest,
      actualDigest: digest(row.body),
      bodyBytes: Buffer.byteLength(row.body),
    })),
  };
  try {
    const journal = crashJournal(snapshot);
    diagnostic.journal = { ...info(journal.text), identity: journal.identity };
    const canonical = messageText(snapshot.messages.find((row) => row.role === 'assistant') ?? { content: '' });
    let offset = 0;
    while (offset < canonical.length && offset < journal.text.length && canonical[offset] === journal.text[offset]) offset++;
    if (canonical !== journal.text)
      diagnostic.divergence = {
        utf16Offset: offset,
        canonicalCodePointOffset: [...canonical.slice(0, offset)].length,
        journalCodePointOffset: [...journal.text.slice(0, offset)].length,
        canonicalWindow: canonical.slice(Math.max(0, offset - 64), offset + 64),
        journalWindow: journal.text.slice(Math.max(0, offset - 64), offset + 64),
      };
  } catch (error) {
    diagnostic.journalFailure = error.message;
  }
  return diagnostic;
}
async function until(operation, signal) {
  const deadline = Date.now() + 25000;
  let last;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last ?? Error('SC19_ORACLE_DEADLINE');
}
export async function verifyStorageQuota(context, registerFixture) {
  const { page, client, environment, signal } = context;
  const initial = assertGenerationResourceDiagnostics(await client.messageRouter.queryGenerationResourceDiagnostics.query());
  if (initial.storage.maxLogicalBytes !== 256 * 1024 || initial.storage.logicalBytes > 224 * 1024) throw Error('SC19_PRIVATE_QUOTA_HEADROOM_REQUIRED');
  const prompt = 'SC19_SYNTHETIC_EXHAUST_DIAGNOSTIC_QUOTA';
  const fixture = await startModelFixture({
    scenario: {
      id: 'SC19-real-storage-quota',
      turns: [
        {
          id: 'quota',
          expect: { model: 'fixture-model', stream: true, lastUserMessage: prompt },
          expectedOutcome: 'cancelled',
          chunks: [
            { text: QUOTA_PREFIX },
            { barrier: 'confirmed-prefix' },
            ...Array.from({ length: 128 }, (_, i) => ({ text: `[${i}]` + 'q'.repeat(8192) })),
            { barrier: 'must-not-complete' },
          ],
        },
      ],
    },
  });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'storage-quota');
  await mkdir(workspace);
  const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
  const databasePath = environment.env.LILKA_DATABASE_PATH,
    conversationId = seeded.http.conversationId;
  const report = { status: 'running', scenario: 'SC19', quotaBytes: 256 * 1024, initial };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'storage-quota.json'), JSON.stringify(report, null, 2));
  try {
    await save();
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?conversation=${conversationId}`);
    const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
    await composer.waitFor({ state: 'visible', timeout: 20000 });
    await composer.fill(prompt);
    await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'confirmed-prefix', { timeoutMs: 20000 });
    await until(async () => {
      const snapshot = await readCrashSnapshot(databasePath, conversationId);
      if (crashJournal(snapshot).text !== QUOTA_PREFIX) throw Error('SC19_PREFIX_NOT_DURABLE');
      return snapshot;
    }, signal);
    fixture.releaseBarrier('confirmed-prefix');
    report.terminal = await until(async () => {
      const snapshot = await readCrashSnapshot(databasePath, conversationId);
      const { Database } = await import('bun:sqlite');
      const db = new Database(databasePath, { readonly: true });
      let error;
      try {
        error = db.query('SELECT error FROM conversation_generation_run_entity WHERE conversationId=?').get(conversationId)?.error;
      } finally {
        db.close();
      }
      return assertQuotaTerminal({
        snapshot,
        error,
        resources: await client.messageRouter.queryGenerationResourceDiagnostics.query(),
        events: fixture.events,
      });
    }, signal);
    for (let tick = 0; tick < 15; tick++) {
      signal.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (fixture.events.some((event) => event.type === 'unexpected') || fixture.events.filter((event) => event.type === 'accepted').length !== 1)
        throw Error('SC19_QUOTA_HIDDEN_REDISPATCH');
    }
    await fixture.waitForEvent((event) => event.type === 'cancelled', { timeoutMs: 10000 });
    fixture.assertComplete();
    await page
      .getByRole('alert')
      .filter({ hasText: /quota|capacity|persist|intern|capacidade/i })
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    report.status = 'passed';
    report.uiObservedTerminal = true;
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    try {
      const snapshot = await readCrashSnapshot(databasePath, conversationId);
      report.failureSnapshot = quotaFailureDiagnostic(snapshot);
    } catch (diagnosticError) {
      report.snapshotFailure = diagnosticError.message;
    }
    await save();
    throw error;
  }
}
