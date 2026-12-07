import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { crashJournal, readCrashSnapshot } from './crash-matrix.mjs';
import { assertImmutablePrefix, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
import { assertGenerationResourceDiagnostics } from './resource-diagnostics.mjs';
import { holdOwnedSqlite } from './sqlite-pressure-lock.mjs';
export function assertPressureTerminal(before, after, { cancel, prefix, final }) {
  assertImmutablePrefix(before, after);
  const journal = crashJournal(after),
    assistants = after.messages.filter((row) => row.role === 'assistant');
  if (!journal.text.startsWith(prefix) || assistants.length !== 1 || messageText(assistants[0]) !== journal.text)
    throw Error('PRESSURE_CANONICAL_JOURNAL_PREFIX');
  if (cancel) {
    if (after.runs[0]?.status !== 'cancelled' || assistants[0].lifecycleStatus !== 'cancelled' || journal.text.includes(final))
      throw Error('PRESSURE_CANCEL_NOT_DURABLE');
  } else if (after.runs[0]?.status !== 'completed' || !journal.text.endsWith(final) || assistants[0].lifecycleStatus !== 'completed')
    throw Error('PRESSURE_RESUME_NOT_DURABLE');
  return {
    runId: after.runs[0].id,
    assistantId: assistants[0].id,
    confirmedUtf8Bytes: Buffer.byteLength(journal.text),
    committedBatches: journal.identity.length,
  };
}
/** This lane proves actual renderer pause + owned physical SQLite writer lock.
 * Genuine SQLITE_FULL has a separate actual SDK/SQLite proof and OS-volume L2
 * gate; no PRAGMA on another connection or fake trigger is claimed here. */
export async function verifyStoragePressure(context, registerFixture, { spawnOwned, rendererCDP }) {
  if (typeof rendererCDP !== 'function') throw Error('PRESSURE_PUBLIC_RENDERER_CDP_REQUIRED');
  const { page, client, environment, signal } = context;
  const report = {
    scenario: 'storage-pressure',
    status: 'running',
    acceptanceScope: 'simultaneous renderer pause and real SQLite writer lock; resume and cancellation settlement',
    physicalSqliteFull: 'separate-engine-SDK-proof-and-packaged-OS-capability-gate',
    cases: [],
  };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'storage-pressure.json'), JSON.stringify(report, null, 2));
  try {
    for (const cancel of [false, true]) {
      const prefix = `STORAGE_PRESSURE_${cancel ? 'CANCEL' : 'RESUME'}_PREFIX`,
        final = 'PRESSURE_CONFIRMED_FINAL';
      const fixture = await startModelFixture({
        scenario: {
          id: prefix,
          turns: [
            {
              id: 'pressure',
              expect: { model: 'fixture-model', stream: true, lastUserMessage: prefix },
              expectedOutcome: cancel ? 'cancelled' : 'completed',
              chunks: [
                { text: prefix },
                { barrier: 'pressure-prefix-held' },
                ...Array.from({ length: 128 }, (_, index) => ({ text: `[${index}]` + '界'.repeat(1024) })),
                { barrier: 'pressure-tail-held' },
                { text: final },
              ],
            },
          ],
        },
      });
      registerFixture(fixture);
      const workspace = path.join(environment.paths.workspaces, prefix);
      await mkdir(workspace, { recursive: true });
      const seed = await seedQualitySmoke({ client, workspace, modelFixture: fixture }),
        conversationId = seed.http.conversationId;
      await submitThroughUi(page, seed.projectId, conversationId, prefix);
      await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'pressure-prefix-held');
      const before = await until(async () => {
        const value = await readCrashSnapshot(environment.env.LILKA_DATABASE_PATH, conversationId);
        if (crashJournal(value).text !== prefix || value.runs.length !== 1) throw Error('PRESSURE_PREFIX_NOT_COMMITTED');
        return value;
      }, signal);
      const baseline = assertGenerationResourceDiagnostics(await client.messageRouter.queryGenerationResourceDiagnostics.query());
      const holder = await holdOwnedSqlite({ spawnOwned, environment, signal });
      registerFixture(holder);
      const cdp = await rendererCDP();
      let paused = false;
      try {
        await cdp.send('Debugger.enable');
        const stopped = new Promise((resolve) => cdp.once('Debugger.paused', resolve));
        await cdp.send('Debugger.pause');
        await stopped;
        paused = true;
        fixture.releaseBarrier('pressure-prefix-held');
        await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'pressure-tail-held');
        const measured = await until(
          async () => {
            const data = assertGenerationResourceDiagnostics(await client.messageRouter.queryGenerationResourceDiagnostics.query());
            if (data.streams.journal.usedBytes <= baseline.streams.journal.usedBytes) throw Error('PRESSURE_PENDING_JOURNAL_NOT_OBSERVED');
            return data;
          },
          signal,
          10000,
        );
        let cancellation;
        if (cancel) {
          cancellation = client.messageRouter.cancelConversationGeneration.mutate({ conversationId, runId: before.runs[0].id });
          void cancellation.catch(() => undefined);
          await fixture.waitForEvent((event) => event.type === 'cancelled' && event.turnId === 'pressure', { timeoutMs: 10000 });
        }
        const heldUntil = new Date().toISOString();
        if (measured.backendProcessMemory.observedAt > heldUntil || holder.events.some((event) => event.stage === 'closed'))
          throw Error('PRESSURE_RESOURCE_SAMPLE_NOT_DURING_LOCK');
        await holder.close();
        if (cancellation) {
          const result = await cancellation;
          if (result.status !== 'cancelled') throw Error('PRESSURE_CANCEL_ACK');
        }
        await cdp.send('Debugger.resume');
        paused = false;
        if (!cancel) fixture.releaseBarrier('pressure-tail-held');
        const after = await until(async () => {
          const value = await readCrashSnapshot(environment.env.LILKA_DATABASE_PATH, conversationId);
          assertPressureTerminal(before, value, { cancel, prefix, final });
          return value;
        }, signal);
        fixture.assertComplete();
        if (fixture.events.filter((event) => event.type === 'accepted').length !== 1 || fixture.events.some((event) => event.type === 'unexpected'))
          throw Error('PRESSURE_REDISPATCH');
        report.cases.push({
          cancel,
          status: 'passed',
          ...assertPressureTerminal(before, after, { cancel, prefix, final }),
          rendererPaused: true,
          writerHeld: holder.events.map((event) => ({ stage: event.stage, pid: event.pid })),
          resourceWhileHeld: measured,
          heldUntil,
          requests: 1,
        });
        await save();
      } finally {
        try {
          await holder.close();
        } finally {
          try {
            if (paused) await cdp.send('Debugger.resume');
            await cdp.send('Debugger.disable');
          } finally {
            await cdp.detach();
          }
        }
      }
    }
    report.status = 'passed';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  }
}
