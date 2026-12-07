import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { makeAcpNativePressureScenario } from './acp-local-closure.mjs';
import { assertFixtureExited, submit, until } from './acp-local-ui.mjs';
import { captureNativePressureFailure } from './acp-native-pressure-diagnostics.mjs';
import { readNativePressureTerminal, visitNativePressureJournal } from './acp-native-pressure-journal.mjs';
import { nativePressureOutput } from './acp-native-pressure-payload.mjs';
import { crashJournal, readCrashSnapshot } from './crash-matrix.mjs';
import { assertConversationOracle } from './quality-smoke.mjs';
import { verifyRawOrphanPressure } from './raw-orphan-pressure.mjs';
import { assertGenerationResourceDiagnostics, assertTransportResourcesSettled } from './resource-diagnostics.mjs';
import { holdOwnedSqlite } from './sqlite-pressure-lock.mjs';
export function createNativePressureJournalOracle({ profile = 'required-4k' } = {}) {
  const intents = new Set(),
    acks = new Map();
  let thought = false,
    observedParts = 0;
  const transcriptHash = createHash('sha256');
  return {
    observe(part) {
      transcriptHash.update(JSON.stringify({ ...part.payload, type: part.type }));
      observedParts++;
      if (['reasoning', 'reasoning-delta'].includes(part.type) && String(part.payload.text ?? '').includes('PRIVATE_PRESSURE_THINK_π🙂漢字')) thought = true;
      if (!['tool-call', 'tool-result', 'tool-error'].includes(part.type)) return;
      const id = part.payload.toolCallId,
        match = /^pressure-native-(\d{4})$/.exec(id ?? '');
      if (!match || Number(match[1]) >= 2000) throw Error('NATIVE_PRESSURE_UNKNOWN_TOOL');
      if (part.type === 'tool-error') throw Error('NATIVE_PRESSURE_TOOL_ERROR');
      if (part.type === 'tool-call') {
        if (acks.has(id)) throw Error('NATIVE_PRESSURE_INTENT_AFTER_ACK');
        intents.add(id);
      } else {
        if (!intents.has(id) || acks.has(id)) throw Error('NATIVE_PRESSURE_ACK_ORDER_OR_DUPLICATE');
        const expected = nativePressureOutput(Number(match[1]), { profile });
        if (part.payload.output !== expected) throw Error('NATIVE_PRESSURE_UNICODE_RESULT_MISMATCH');
        acks.set(id, 1);
      }
    },
    finish() {
      if (intents.size !== 2000 || acks.size !== 2000 || !thought) throw Error(`NATIVE_PRESSURE_COUNTS:${intents.size}:${acks.size}:${thought}`);
      return {
        parts: observedParts,
        partsSha256: transcriptHash.digest('hex'),
        logicalNativeCalls: 2000,
        nativeResults: 2000,
        reasoningUnicode: true,
        lilkaEffects: 0,
        profile,
        ...(profile === 'required-4k' ? { resultUtf8Bytes: 4096, totalResultUtf8Bytes: 2000 * 4096 } : {}),
      };
    },
  };
}
export function assertNativePressureJournal(parts, options) {
  const oracle = createNativePressureJournalOracle(options);
  for (const part of parts) oracle.observe(part);
  return oracle.finish();
}
export function assertNativePressureDetailPage(page, { messageId, conversationId, reference, cursor }) {
  if (
    page.messageId !== messageId ||
    page.ownerId !== conversationId ||
    page.representation !== 'journal-redacted' ||
    ['type', 'version', 'executionId', 'throughSequence', 'ownerKind'].some((key) => page.source?.[key] !== reference[key]) ||
    !Array.isArray(page.parts) ||
    !page.parts.length
  )
    throw Error('NATIVE_PRESSURE_DETAIL_IDENTITY');
  let prior = cursor;
  for (const part of page.parts) {
    if (
      !Number.isSafeInteger(part.sequence) ||
      !Number.isSafeInteger(part.partIndex) ||
      part.sequence > reference.throughSequence ||
      (prior && (part.sequence < prior.afterSequence || (part.sequence === prior.afterSequence && part.partIndex <= prior.afterPartIndex)))
    )
      throw Error('NATIVE_PRESSURE_DETAIL_CURSOR');
    prior = { afterSequence: part.sequence, afterPartIndex: part.partIndex };
  }
  if (page.done !== (page.nextCursor === null)) throw Error('NATIVE_PRESSURE_DETAIL_CURSOR');
  if (page.nextCursor && (page.nextCursor.afterSequence !== prior.afterSequence || page.nextCursor.afterPartIndex !== prior.afterPartIndex))
    throw Error('NATIVE_PRESSURE_DETAIL_CURSOR');
  if (Buffer.byteLength(JSON.stringify(page)) > 16384) throw Error('NATIVE_PRESSURE_DETAIL_PAGE_CAP');
  return page;
}
export async function waitForNativePressureNarrative(context, messageId) {
  const article = context.page.locator('article.lk-agent-response').filter({ hasText: 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL' });
  const details = context.page.locator(`[data-journal-transcript-detail="${messageId}"]`);
  await until(
    async () => {
      context.signal?.throwIfAborted();
      if (
        (await article.count()) !== 1 ||
        !(await article.isVisible()) ||
        !(await article.getByText('PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL', { exact: true }).isVisible()) ||
        (await details.count()) !== 1 ||
        !(await details.isVisible())
      )
        throw Error('NATIVE_PRESSURE_NARRATIVE_NOT_VISIBLE');
      return true;
    },
    context.signal,
    30000,
  );
  context.signal?.throwIfAborted();
  return details;
}
async function verifyNativePressureDetails(context, seed, snapshot) {
  const assistants = snapshot.messages.filter((message) => message.role === 'assistant');
  if (assistants.length !== 1) throw Error('NATIVE_PRESSURE_DETAIL_ASSISTANT');
  const assistant = assistants[0],
    parts = typeof assistant.streamParts === 'string' ? JSON.parse(assistant.streamParts) : assistant.streamParts,
    reference = parts?.[0];
  if (parts?.length !== 1 || reference?.type !== 'journal-transcript-reference' || reference.version !== 1 || reference.ownerKind !== 'conversation')
    throw Error('NATIVE_PRESSURE_CANONICAL_REFERENCE_REQUIRED');
  const details = await waitForNativePressureNarrative(context, assistant.id);
  await details.locator('summary').click();
  const pages = [];
  let cursor;
  try {
    for (let index = 0; index < 3; index++) {
      const expected = assertNativePressureDetailPage(
        await context.client.messageRouter.queryConversationMessageJournalPage.query({
          conversationId: seed.conversationId,
          messageId: assistant.id,
          ...cursor,
        }),
        {
          messageId: assistant.id,
          conversationId: seed.conversationId,
          reference,
          cursor,
        },
      );
      const text = await until(async () => {
        const pre = details.locator('pre');
        if ((await pre.count()) !== 1 || !(await pre.isVisible())) throw Error('NATIVE_PRESSURE_DETAIL_NOT_VISIBLE');
        const text = await pre.innerText();
        if (JSON.stringify(JSON.parse(text)) !== JSON.stringify(expected.parts)) throw Error('NATIVE_PRESSURE_DETAIL_PAGE_NOT_EXACT');
        return text;
      }, context.signal);
      if (!/redaction|redação/i.test(await details.innerText()) || Buffer.byteLength(text) > 128 * 1024)
        throw Error('NATIVE_PRESSURE_DETAIL_REPRESENTATION_OR_DOM_CAP');
      pages.push({
        partCount: expected.parts.length,
        cursor: cursor ?? null,
        nextCursor: expected.nextCursor,
        domBytes: Buffer.byteLength(text),
        sha256: createHash('sha256').update(text).digest('hex'),
      });
      if (index === 2) break;
      if (!expected.nextCursor) throw Error('NATIVE_PRESSURE_DETAIL_EXPECTED_MORE');
      cursor = expected.nextCursor;
      await details.locator('[data-journal-next]').click();
    }
  } finally {
    await details.locator('summary').click();
    await until(async () => {
      if ((await details.locator('pre').count()) || (await details.locator('[data-journal-detail-page]').count()))
        throw Error('NATIVE_PRESSURE_DETAIL_DOM_RETAINED');
      return true;
    }, context.signal);
  }
  return {
    narrativeVisible: true,
    representation: 'journal-redacted',
    reference,
    pages,
    closedDomReleased: true,
  };
}
const EXPORT_LIMIT = 64 * 1024 * 1024;
function pressurePartsProof(parts) {
  const oracle = createNativePressureJournalOracle(),
    hash = createHash('sha256');
  let count = 0;
  for (const part of parts) {
    if (!part || typeof part.type !== 'string' || part.type === 'journal-transcript-reference') throw Error('NATIVE_PRESSURE_EXPORT_REFERENCE_OR_PART');
    oracle.observe({ type: part.type, payload: part });
    hash.update(JSON.stringify(part));
    count++;
    if (count > 10000) throw Error('NATIVE_PRESSURE_EXPORT_PART_CAP');
  }
  return { parts: count, partsSha256: hash.digest('hex'), ...oracle.finish() };
}
export function assertNativePressureJsonExport(document, { messageId, runId, expectedLifecycle = 'completed' }) {
  if (!document || !Array.isArray(document.messages) || document.messages.length > 5) throw Error('NATIVE_PRESSURE_EXPORT_MESSAGES');
  const assistants = document.messages.filter((message) => message.role === 'assistant');
  if (
    assistants.length !== 1 ||
    assistants[0].id !== messageId ||
    assistants[0].generationRunId !== runId ||
    assistants[0].lifecycleStatus !== expectedLifecycle ||
    assistants[0].content !== 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL' ||
    !Array.isArray(assistants[0].streamParts)
  )
    throw Error('NATIVE_PRESSURE_EXPORT_ASSISTANT');
  return pressurePartsProof(assistants[0].streamParts);
}
export function assertNativePressureMarkdownExport(text, expected) {
  if (
    typeof text !== 'string' ||
    Buffer.byteLength(text) > EXPORT_LIMIT ||
    !text.includes('PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL') ||
    text.includes('journal-transcript-reference')
  )
    throw Error('NATIVE_PRESSURE_MARKDOWN_EXPORT');
  const oracle = createNativePressureJournalOracle(),
    hash = createHash('sha256');
  let count = 0,
    groups = 0;
  for (const line of text.split('\n')) {
    if (line === '    [') {
      groups++;
      continue;
    }
    if (!line.startsWith('    {') && !line.startsWith('    ,{')) continue;
    if (Buffer.byteLength(line) > 65540) throw Error('NATIVE_PRESSURE_MARKDOWN_PART_CAP');
    const part = JSON.parse(line.slice(line.startsWith('    ,') ? 5 : 4));
    if (!part || typeof part.type !== 'string' || part.type === 'journal-transcript-reference') throw Error('NATIVE_PRESSURE_EXPORT_REFERENCE_OR_PART');
    oracle.observe({ type: part.type, payload: part });
    hash.update(JSON.stringify(part));
    if (++count > 10000) throw Error('NATIVE_PRESSURE_EXPORT_PART_CAP');
  }
  const proof = {
    parts: count,
    partsSha256: hash.digest('hex'),
    ...oracle.finish(),
  };
  if (groups !== 1 || proof.parts !== expected.parts || proof.partsSha256 !== expected.partsSha256) throw Error('NATIVE_PRESSURE_MARKDOWN_EXPORT_DIFFERENT');
  return proof;
}
async function readNativePressureReopenState(database, conversationId) {
  const snapshot = await readNativePressureTerminal(database, conversationId),
    { Database } = await import('bun:sqlite'),
    db = new Database(database, { readonly: true });
  try {
    return {
      ...snapshot,
      anchors: db
        .query("SELECT id,executionId,modelCallId,actorUserId FROM message_entity WHERE conversationId=? AND role='assistant' ORDER BY rowid LIMIT 3")
        .all(conversationId),
      traces: db
        .query('SELECT id,status,generationRunId,principalId,projectId FROM execution_trace_entity WHERE conversationId=? ORDER BY rowid LIMIT 3')
        .all(conversationId),
      calls: db
        .query(
          'SELECT c.id,c.executionId,c.status,c.phase FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.conversationId=? ORDER BY c.rowid LIMIT 3',
        )
        .all(conversationId),
    };
  } finally {
    db.close();
  }
}
export function assertNativePressureReopened(before, after, beforeJournal, afterJournal) {
  const assistant = before.messages?.find((message) => message.role === 'assistant'),
    source = assistant ? JSON.parse(assistant.streamParts)?.[0] : null,
    anchor = before.anchors?.[0];
  if (
    !assistant ||
    before.runs?.length !== 1 ||
    before.runs[0].status !== 'completed' ||
    before.anchors?.length !== 1 ||
    anchor.id !== assistant.id ||
    source?.type !== 'journal-transcript-reference' ||
    anchor.executionId !== source.executionId ||
    before.traces?.length !== 1 ||
    before.traces[0].id !== source.executionId ||
    before.traces[0].generationRunId !== assistant.generationRunId ||
    before.traces[0].status !== 'completed' ||
    before.calls?.length !== 1 ||
    before.calls[0].id !== anchor.modelCallId ||
    before.calls[0].executionId !== source.executionId ||
    before.calls[0].status !== 'completed'
  )
    throw Error('NATIVE_PRESSURE_RESTART_ANCHOR_OWNER');
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('NATIVE_PRESSURE_RESTART_CANONICAL_CHANGED');
  for (const key of ['batches', 'parts', 'canonicalBytes', 'modelCalls', 'ledgerSha256', 'text'])
    if (beforeJournal[key] !== afterJournal[key]) throw Error(`NATIVE_PRESSURE_RESTART_JOURNAL_CHANGED:${key}`);
  if (JSON.stringify(beforeJournal.counts) !== JSON.stringify(afterJournal.counts)) throw Error('NATIVE_PRESSURE_RESTART_RESULTS_CHANGED');
  return {
    canonicalIdentityPreserved: true,
    committedLedgerPreserved: true,
    canonicalRowsUnchanged: true,
  };
}
async function verifyNativePressureExports(context, seed, snapshot, { expectedLifecycle = 'completed' } = {}) {
  const assistant = snapshot.messages.find((message) => message.role === 'assistant'),
    run = snapshot.runs[0];
  if (!assistant || !run) throw Error('NATIVE_PRESSURE_EXPORT_OWNER');
  const proofs = {};
  for (const format of ['json', 'markdown']) {
    context.signal?.throwIfAborted();
    const url = new URL(`/conversations/${seed.conversationId}/export?format=${format}`, context.endpoint);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password) throw Error('NATIVE_PRESSURE_EXPORT_ENDPOINT');
    const response = await context.page.context().request.get(url.href, { timeout: 60000 });
    try {
      if (response.status() !== 200 || !(response.headers()['content-type'] ?? '').includes(format === 'json' ? 'application/json' : 'text/markdown'))
        throw Error(`NATIVE_PRESSURE_EXPORT_HTTP:${format}:${response.status()}`);
      const body = await response.body();
      context.signal?.throwIfAborted();
      if (body.length > EXPORT_LIMIT) throw Error('NATIVE_PRESSURE_EXPORT_BODY_CAP');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(body);
      const details =
        format === 'json'
          ? assertNativePressureJsonExport(JSON.parse(text), {
              messageId: assistant.id,
              runId: run.id,
              expectedLifecycle,
            })
          : assertNativePressureMarkdownExport(text, proofs.json);
      proofs[format] = {
        ...details,
        bytes: body.length,
        sha256: createHash('sha256').update(body).digest('hex'),
      };
    } finally {
      await response.dispose();
    }
  }
  return {
    representation: 'public-redacted-export',
    rawEqualityScope:
      'This synthetic fixture contains no credential/secret fields; equality with private canonical parts is asserted only for this fixture, not for secret-bearing exports.',
    browserSessionRequest: true,
    ...proofs,
  };
}
export async function closeNativePressureForeground(context) {
  const mountedResources = await context.client.messageRouter.queryGenerationResourceDiagnostics.query();
  await context.page.goto('about:blank');
  if (context.page.url() !== 'about:blank') throw Error('NATIVE_PRESSURE_FOREGROUND_NOT_CLOSED');
  return { scope: 'foreground-closed-quiet', action: 'actual-about-blank-navigation', mountedResources };
}
async function nativePressureSettled(context) {
  const foreground = await closeNativePressureForeground(context);
  const settled = await until(async () => {
    const value = assertTransportResourcesSettled(await context.client.messageRouter.queryGenerationResourceDiagnostics.query());
    if (value.streams.transport.connections !== 0) throw Error('NATIVE_PRESSURE_FOREGROUND_CONNECTION_RETAINED');
    for (const stage of ['journal', 'runRetention', 'channels', 'contextSource', 'acpRawReader', 'dialogue', 'replay'])
      if (value.streams[stage].usedBytes !== 0) throw Error(`NATIVE_PRESSURE_CREDIT_RETAINED:${stage}`);
    return value;
  }, context.signal);
  return { ...settled, foreground };
}
async function verifyNativePressureReopens(context, seed, snapshot, journal, fixture) {
  const phases = [];
  const endpointBefore = await fixture.health();
  const settledBefore = await nativePressureSettled(context);
  const before = await readNativePressureReopenState(context.environment.env.LILKA_DATABASE_PATH, seed.conversationId);
  if (JSON.stringify({ runs: before.runs, messages: before.messages }) !== JSON.stringify(snapshot)) throw Error('NATIVE_PRESSURE_RESTART_BEFORE_CHANGED');
  const exportsBefore = await verifyNativePressureExports(context, seed, before);
  if (exportsBefore.json.parts !== journal.parts || exportsBefore.json.partsSha256 !== journal.counts.partsSha256)
    throw Error('NATIVE_PRESSURE_EXPORT_DIFFERS_FROM_RAW_JOURNAL');
  const requests = fixture.events.filter((event) => event.type === 'request' && event.method === 'session/prompt').length;
  if (requests !== 1 || fixture.acceptedSequence.length !== 1) throw Error('NATIVE_PRESSURE_RESTART_INITIAL_DISPATCH');
  for (let iteration = 1; iteration <= 2; iteration++) {
    context = {
      ...context,
      ...(await context.restartApp({ termination: 'kill-owned' })),
    };
    const endpointAfterBoot = await fixture.health();
    await context.page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seed.projectId}/work?conversation=${seed.conversationId}`);
    await context.page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 30000 });
    const latest = await context.client.messageRouter.queryLatestConversationGeneration.query({ conversationId: seed.conversationId });
    if (latest?.runId !== snapshot.runs[0].id || latest.status !== 'completed') throw Error('NATIVE_PRESSURE_RESTART_RUN_NOT_COMPLETED');
    const after = await readNativePressureReopenState(context.environment.env.LILKA_DATABASE_PATH, seed.conversationId);
    const afterJournal = await visitNativePressureJournal(
      context.environment.env.LILKA_DATABASE_PATH,
      seed.conversationId,
      createNativePressureJournalOracle(),
    );
    const identity = assertNativePressureReopened(before, after, journal, afterJournal);
    const details = await verifyNativePressureDetails(context, seed, after),
      exports = await verifyNativePressureExports(context, seed, after);
    for (const format of ['json', 'markdown'])
      if (exports[format].partsSha256 !== exportsBefore[format].partsSha256 || exports[format].parts !== exportsBefore[format].parts)
        throw Error('NATIVE_PRESSURE_RESTART_EXPORT_CHANGED');
    for (let tick = 0; tick < 15; tick++) {
      context.signal?.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (
        fixture.acceptedSequence.length !== 1 ||
        fixture.oracleErrors.length ||
        fixture.events.filter((event) => event.type === 'request' && event.method === 'session/prompt').length !== requests
      )
        throw Error('NATIVE_PRESSURE_RESTART_REDISPATCH');
    }
    const endpointAfterQuiescence = await fixture.health();
    phases.push({
      iteration,
      endpointAfterBoot,
      endpointAfterQuiescence,
      termination: 'kill-owned',
      ...identity,
      journal: afterJournal,
      details,
      exports,
      resources: await nativePressureSettled(context),
    });
  }
  return {
    context,
    proof: {
      settledBefore,
      endpointBefore,
      exportsBefore,
      phases,
      acceptedBusinessRequests: 1,
      noAutomaticInference: true,
    },
  };
}
export async function verifyAcpNativePressure(context, registerFixture, { spawnOwned }) {
  const directory = path.join(context.environment.root, 'native-pressure'),
    workspace = path.join(context.environment.paths.workspaces, 'native-pressure');
  await mkdir(directory, { recursive: true });
  await mkdir(workspace, { recursive: true });
  const fixture = await createAcpFixtureEndpoint({
    directory,
    scenario: makeAcpNativePressureScenario(),
    ownershipMode: 'external-supervisor',
    externalOwnership: {
      environment: context.environment,
      isolation: context.isolation,
    },
  });
  registerFixture(fixture);
  const seed = await seedAcpLocal({
      client: context.client,
      workspace,
      fixture,
      label: 'Native protocol pressure',
    }),
    database = context.environment.env.LILKA_DATABASE_PATH;
  let stage = 'submit';
  const campaignStarted = performance.now(),
    phaseTimings = [];
  const recordPhase = async (name, metadata = {}) => {
    stage = name;
    if (phaseTimings.length >= 32) throw Error('NATIVE_PRESSURE_PHASE_CAP');
    phaseTimings.push({
      phase: name,
      elapsedMs: performance.now() - campaignStarted,
      observedAt: new Date().toISOString(),
      ...metadata,
    });
    await writeFile(
      path.join(context.environment.paths.artifacts, 'acp-native-pressure-progress.json'),
      JSON.stringify(
        {
          status: 'running',
          canonicalDeadlineMs: 120000,
          fixtureLifetimeMs: 600000,
          phaseTimings,
        },
        null,
        2,
      ),
    );
  };
  await recordPhase('submit', { endpoint: await fixture.health() });
  try {
    const run = await submit(context, seed, 'PRESSURE_ACP_RUN');
    await recordPhase('initial-prefix-wait');
    await fixture.waitForEvent((e) => e.type === 'barrier' && e.name === 'initialprefixcommitted', 30000);
    await until(async () => {
      const j = crashJournal(await readCrashSnapshot(database, seed.conversationId));
      if (j.text !== 'PRESSURE_ACP_PREFIX') throw Error('NATIVE_PRESSURE_PREFIX_NOT_COMMITTED');
      return true;
    }, context.signal);
    await recordPhase('initial-prefix-committed');
    let lock, heldProcessSample;
    const samples = [assertGenerationResourceDiagnostics(await context.client.messageRouter.queryGenerationResourceDiagnostics.query())];
    try {
      await recordPhase('sqlite-lock');
      lock = await holdOwnedSqlite({
        spawnOwned,
        environment: context.environment,
        signal: context.signal,
      });
      registerFixture(lock);
      await recordPhase('sqlite-writer-actually-held');
      fixture.control('release', { name: 'initialprefixcommitted' });
      await recordPhase('native-burst-held');
      await fixture.waitForEvent((e) => e.type === 'barrier' && e.name === 'after-burst', 30000);
      await recordPhase('native-burst-emitted');
      heldProcessSample = await context.observeResources();
      if (heldProcessSample.status !== 'available') throw Error('NATIVE_PRESSURE_RESOURCE_SAMPLE_UNAVAILABLE');
      const heldJournal = crashJournal(await readCrashSnapshot(database, seed.conversationId));
      if (heldJournal.text !== 'PRESSURE_ACP_PREFIX') throw Error('NATIVE_PRESSURE_UNCOMMITTED_TEXT_APPEARED');
    } finally {
      await lock?.close();
      await recordPhase('sqlite-writer-actually-closed');
    }
    fixture.control('release', { name: 'after-burst' });
    await recordPhase('terminal-canonical-ui');
    const terminalStarted = performance.now();
    let rawCompleteRecorded = false;
    await until(
      async () => {
        const { Database } = await import('bun:sqlite'),
          observer = new Database(database, { readonly: true });
        let noteRawComplete = false;
        try {
          const call = observer
            .query(
              'SELECT c.nextPartIndex FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.conversationId=? ORDER BY c.rowid LIMIT 2',
            )
            .all(seed.conversationId);
          if (!rawCompleteRecorded && call.length === 1 && call[0].nextPartIndex === 6004) {
            rawCompleteRecorded = true;
            noteRawComplete = true;
          }
        } finally {
          observer.close();
        }
        if (noteRawComplete) await recordPhase('raw-6004-parts-committed', { nextPartIndex: 6004 });
        const result = await context.client.messageRouter.queryConversationMessagesPage.query({ conversationId: seed.conversationId, limit: 100 });
        assertConversationOracle(result.messages, [
          {
            prompt: 'PRESSURE_ACP_RUN',
            expected: 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL',
          },
        ]);
        const current = await context.client.messageRouter.queryLatestConversationGeneration.query({ conversationId: seed.conversationId });
        if (current?.runId !== run.id || current.status !== 'completed') throw Error('NATIVE_PRESSURE_CANONICAL_TERMINAL_PENDING');
        return current;
      },
      context.signal,
      120000,
    );
    await recordPhase('canonical-terminal-durable', {
      terminalWaitMs: performance.now() - terminalStarted,
    });
    fixture.assertScriptComplete();
    fixture.assertLifecycleComplete();
    if (fixture.events.some((e) => e.type === 'effect-script-started')) throw Error('NATIVE_PRESSURE_UNEXPECTED_EFFECT');
    const snapshot = await readNativePressureTerminal(database, seed.conversationId),
      journal = await visitNativePressureJournal(database, seed.conversationId, createNativePressureJournalOracle()),
      counts = journal.counts;
    if (snapshot.runs.length !== 1 || snapshot.runs[0].status !== 'completed' || fixture.acceptedSequence.length !== 1)
      throw Error('NATIVE_PRESSURE_RUN_OR_REDISPATCH');
    await recordPhase('journal-reference-ui-details');
    const journalDetails = await verifyNativePressureDetails(context, seed, snapshot);
    await assertFixtureExited(context, fixture);
    await recordPhase('canonical-reference-export-two-restarts');
    const reopened = await verifyNativePressureReopens(context, seed, snapshot, journal, fixture);
    context = reopened.context;
    await recordPhase('raw-orphan-confirmed-prefix-two-boots');
    const rawOrphan = await verifyRawOrphanPressure(context, seed, fixture, {
      verifyDetails: verifyNativePressureDetails,
      verifyExports: verifyNativePressureExports,
      createJournalOracle: createNativePressureJournalOracle,
      visitJournal: visitNativePressureJournal,
      readTerminal: readNativePressureTerminal,
    });
    context = rawOrphan.context;
    await recordPhase('final-resource-oracle');
    samples.push(await nativePressureSettled(context));
    const report = {
      status: 'passed',
      phaseTimings,
      canonicalDeadlineMs: 120000,
      fixtureLifetimeMs: 600000,
      performanceAcceptance: false,
      runId: run.id,
      ...counts,
      batches: journal.batches,
      journalLedger: journal,
      journalDetails,
      durableReopens: reopened.proof,
      rawOrphanPressure: rawOrphan.proof,
      samples,
      heldProcessSample,
      lockEvents: lock.events,
      scope: 'Provider-native protocol/journal only; no 2000 Lilka effects.',
    };
    await writeFile(path.join(context.environment.paths.artifacts, 'acp-native-pressure.json'), JSON.stringify(report, null, 2));
    return report;
  } catch (error) {
    // Capture before the runner closes registered fixtures/processes. Diagnostic
    // failure must never replace the original failed 2000-event oracle.
    try {
      await captureNativePressureFailure(context, seed.conversationId, fixture, stage, error);
    } catch {
      /* original failure remains authoritative */
    }
    throw error;
  }
}
