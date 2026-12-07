// Actual packaged public UI/API campaign; root owns app launches.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedTeamQualitySmoke } from '../fixtures/datasets/team-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { DIALOGUE_TEXT, dialogueTeamModelScenario, grantDialogueTools, readDialogueRows } from './dialogue-team-quality-smoke.mjs';
import { assertDialogueResourcesSettled, assertGenerationResourceDiagnostics } from './resource-diagnostics.mjs';
export function dialogueInterruptionText(lane) {
  if (!['cancel', 'restart'].includes(lane)) throw Error('A06_LANE_INVALID');
  return Object.fromEntries(Object.entries(DIALOGUE_TEXT).map(([key, value]) => [key, `${value}_A06_${lane}`]));
}
export function dialogueInterruptionScript(readPending, text) {
  const scenario = dialogueTeamModelScenario(readPending, text);
  // Preserve all seven strict expected requests; last three are forbidden by the
  // interruption oracle rather than broadly matched or removed from the protocol.
  const answer = scenario.turns.find((turn) => turn.id === 'leader-answers');
  answer.expectedOutcome = 'cancelled';
  answer.chunks = [{ text: `A06_ACTIVE_PARENT_PREFIX_${text.prompt}` }, { barrier: 'a06-active-parent-answer-held' }, { text: text.answer }];
  return scenario;
}
/** Fixed metadata projection: retain measured values, never canonical content or unknown payload fields. */
export function dialogueResourceDiagnosticSnapshot(value) {
  const pick = (object, keys) =>
    Object.fromEntries(
      keys
        .filter((key) => object != null && Object.hasOwn(object, key))
        .map((key) => {
          const item = object[key];
          return [key, typeof item === 'string' ? item.slice(0, 256) : item === null || ['number', 'boolean'].includes(typeof item) ? item : '[non-primitive]'];
        }),
    );
  const counters = ['usedBytes', 'peakBytes', 'maxBytes'];
  const transport = [
    'owners',
    'maxOwners',
    'activeResultOwners',
    'connections',
    'maxConnections',
    'liveConnectionMetadataBytes',
    'queuedPackets',
    'acknowledgedWrites',
    'disposedWrites',
  ];
  return {
    streams: Object.fromEntries(
      ['aggregate', 'channels', 'conversationLive', 'journal', 'replay', 'runRetention', 'dialogue', 'contextSource', 'transport', 'acpRawReader'].map(
        (stage) => [
          stage,
          pick(value?.streams?.[stage], [
            ...counters,
            ...(stage === 'dialogue' ? ['liveScopes', 'liveQuestions'] : []),
            ...(stage === 'transport' ? transport : []),
          ]),
        ],
      ),
    ),
    observerRequest: value?.observerRequest === null ? null : pick(value?.observerRequest, ['ownerId', 'reservedBytesAtSnapshot', 'stage']),
    storage: pick(value?.storage, ['status', 'logicalBytes', 'logicalRows', 'maxLogicalBytes', 'maxLogicalRows', 'physicalFileQuota']),
    dialogueStorage: pick(value?.dialogueStorage, ['status', 'logicalBytes', 'logicalRows', 'maxLogicalBytes', 'maxLogicalRows', 'physicalFileQuota']),
    backendProcessMemory: pick(value?.backendProcessMemory, [
      'status',
      'runtime',
      'pid',
      'observedAt',
      'rss',
      'heapUsed',
      'heapTotal',
      'external',
      'arrayBuffers',
      'logicalPayloadAccounting',
      'reason',
    ]),
  };
}
async function recordDialogueResources({ read, save, attempt, phase }) {
  const raw = await read();
  attempt.rawGenerationDiagnostics = { phase, value: dialogueResourceDiagnosticSnapshot(raw) };
  // Persist BEFORE validation so a negative assertion cannot discard its evidence.
  await save();
  return raw;
}
export async function captureDialogueResourcesBeforeAssert(options) {
  const raw = await recordDialogueResources(options);
  assertDialogueResourcesSettled(raw);
  if (options.requireNoConnections && raw.streams.transport.connections !== 0) throw Error('A06_FOREGROUND_CONNECTION_RETAINED');
  return raw;
}
export async function detachDialogueForeground({ page, read, save, attempt, signal }) {
  signal?.throwIfAborted();
  const mounted = await recordDialogueResources({ read, save, attempt, phase: 'foreground-mounted' });
  attempt.foreground = {
    scope: 'foreground-closed-quiet',
    action: 'actual-about-blank-navigation',
    mountedResources: dialogueResourceDiagnosticSnapshot(mounted),
    physicalGcAsserted: false,
    nativeHeapZeroAsserted: false,
  };
  await save();
  signal?.throwIfAborted();
  await page.goto('about:blank');
  signal?.throwIfAborted();
  if (page.url() !== 'about:blank') throw Error('A06_FOREGROUND_NOT_DETACHED');
  return until(
    () =>
      captureDialogueResourcesBeforeAssert({
        read: async () => {
          const raw = await read();
          attempt.foreground.lastDetachedResources = dialogueResourceDiagnosticSnapshot(raw);
          return raw;
        },
        save,
        attempt,
        phase: 'foreground-detached',
        requireNoConnections: true,
      }),
    signal,
  );
}
export async function restoreDialogueForeground(page, url, signal) {
  signal?.throwIfAborted();
  if (typeof url !== 'string' || !url || url.startsWith('about:')) throw Error('A06_APP_RESTORE_URL_REQUIRED');
  await page.goto(url);
  signal?.throwIfAborted();
  if (page.url() !== url) throw Error('A06_APP_RESTORE_URL_CHANGED');
  await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 20000 });
  signal?.throwIfAborted();
}
async function until(read, signal) {
  const end = Date.now() + 20000;
  let last;
  while (Date.now() < end) {
    signal?.throwIfAborted();
    try {
      const value = await read();
      signal?.throwIfAborted();
      return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw last ?? Error('A06_ORACLE_DEADLINE');
}
export async function readInterruptionSnapshot(databasePath, parentId, text) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const question = readDialogueRows(db, parentId, text, { state: 'pending' });
    return interruptionRows(db, parentId, question);
  } finally {
    db.close();
  }
}
function interruptionRows(db, parentId, question) {
  const ids = [parentId, question.leaderId, question.subagentId],
    marks = ids.map(() => '?').join(',');
  return {
    question,
    dialogue: db.query('SELECT questionId,runId,subagentId,state,payload,outcome FROM subagent_dialogue_record WHERE questionId=?').get(question.questionId),
    conversations: db.query(`SELECT id,parentConversationId,projectId,targetId FROM conversation_entity WHERE id IN (${marks}) ORDER BY rowid`).all(...ids),
    runs: db
      .query(`SELECT id,conversationId,status,errorCode FROM conversation_generation_run_entity WHERE conversationId IN (${marks}) ORDER BY rowid`)
      .all(...ids),
    messages: db
      .query(
        `SELECT id,conversationId,role,generationRunId,lifecycleStatus,providerMetadata,content FROM message_entity WHERE conversationId IN (${marks}) ORDER BY rowid LIMIT 32`,
      )
      .all(...ids),
    admissions: db.query('SELECT requestId,teamId,providerId,state FROM execution_admission_state ORDER BY rowid').all(),
    grants: db
      .query(
        `SELECT p.agentId,p.toolId,t.name FROM tool_call_permission p JOIN tools t ON t.id=p.toolId WHERE p.agentId IN (SELECT targetId FROM conversation_entity WHERE id IN (${marks})) ORDER BY p.agentId,p.toolId`,
      )
      .all(...ids),
  };
}
export async function readTerminalInterruptionSnapshot(databasePath, before) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    return interruptionRows(db, before.question.parentId, before.question);
  } finally {
    db.close();
  }
}
export function assertDialogueInterruption({ lane, before, after, events }) {
  const ids = [before.question.parentId, before.question.leaderId, before.question.subagentId];
  const rootAgent = before.conversations.find((row) => row.id === ids[0])?.targetId,
    rootGrants = before.grants.filter((row) => row.agentId === rootAgent);
  if (
    JSON.stringify(rootGrants.map((row) => row.name).sort()) !== JSON.stringify(['ask_parent', 'spawn_subagent', 'spawn_subagent_team', 'submit_result']) ||
    new Set(rootGrants.map((row) => row.toolId)).size !== 4
  )
    throw Error('A06_EXACT_ROOT_GRANTS_REQUIRED');
  if (JSON.stringify(before.conversations) !== JSON.stringify(after.conversations) || JSON.stringify(before.grants) !== JSON.stringify(after.grants))
    throw Error('A06_TOPOLOGY_OR_GRANTS_CHANGED');
  const expected = ['parent-delegates', 'leader-delegates', 'worker-asks', 'leader-answers'];
  if (
    JSON.stringify(events.filter((e) => e.type === 'accepted').map((e) => e.turnId)) !== JSON.stringify(expected) ||
    events.some((e) => e.type === 'unexpected')
  )
    throw Error('A06_HIDDEN_REDISPATCH');
  if (JSON.stringify(events.filter((e) => e.type === 'completed').map((e) => e.turnId)) !== JSON.stringify(expected.slice(0, 3)))
    throw Error('A06_COMPLETED_PREFIX_MISMATCH');
  if (!events.some((e) => e.type === 'cancelled' && e.turnId === 'leader-answers')) throw Error('A06_UPSTREAM_NOT_CLOSED');
  const row = after.dialogue,
    outcome = JSON.parse(row.outcome ?? 'null');
  if (
    row.questionId !== before.dialogue.questionId ||
    row.runId !== before.dialogue.runId ||
    row.subagentId !== before.dialogue.subagentId ||
    row.payload !== before.dialogue.payload ||
    row.state !== 'cancelled' ||
    outcome?.status !== 'cancelled'
  )
    throw Error('A06_PENDING_DIALOGUE_NOT_DURABLY_CANCELLED');
  if (lane === 'restart' && outcome.reason !== 'interrupted_restart') throw Error('A06_RESTART_OUTCOME_REASON');
  if (
    !after.runs.length ||
    after.runs.some((run) => ['pending', 'running', 'waiting_input'].includes(run.status)) ||
    before.runs.some((run) => !after.runs.some((value) => value.id === run.id))
  )
    throw Error('A06_NONTERMINAL_OR_REPLACED_RUN');
  const root = after.runs.filter((run) => run.conversationId === ids[0]);
  if (root.length !== 1 || (lane === 'cancel' ? root[0].status !== 'cancelled' : root[0].status !== 'error' || root[0].errorCode !== 'runtime_restart'))
    throw Error('A06_ROOT_TERMINAL_MISMATCH');
  const users = after.messages.filter((m) => m.role === 'user');
  if (users.length !== 3 || users.some((m) => !before.messages.some((original) => original.id === m.id))) throw Error('A06_NEW_USER_OR_GENERATION');
  const receipts = after.messages.map((m) => ({ row: m, value: JSON.parse(m.providerMetadata ?? '{}').subagentDeliveryReceipt })).filter((item) => item.value);
  if (
    receipts.length !== 2 ||
    receipts.some(
      ({ value }) => !(lane === 'cancel' ? ['cancelled'] : ['cancelled', 'failed']).includes(value.executionStatus) || !ids.includes(value.subagentId),
    )
  )
    throw Error('A06_RECEIPT_STUCK_OR_WRONG_OWNER');
  const beforeReceipts = before.messages
    .map((m) => ({ row: m, value: JSON.parse(m.providerMetadata ?? '{}').subagentDeliveryReceipt }))
    .filter((item) => item.value);
  if (
    beforeReceipts.length !== 2 ||
    receipts.some(
      (item) =>
        !beforeReceipts.some(
          (prior) =>
            prior.row.id === item.row.id &&
            prior.value.receiptId === item.value.receiptId &&
            prior.value.generationRunId === item.value.generationRunId &&
            prior.value.subagentId === item.value.subagentId,
        ),
    )
  )
    throw Error('A06_RECEIPT_IDENTITY_CHANGED');
  const receiptMessageIds = new Set(receipts.map((item) => item.row.id));
  if (after.messages.filter((m) => m.role === 'assistant' && !receiptMessageIds.has(m.id)).some((m) => !['cancelled', 'failed'].includes(m.lifecycleStatus)))
    throw Error('A06_ASSISTANT_NOT_INTERRUPTED');
  const relevantTeams = new Set([...before.runs.map((run) => run.id), before.question.runId, ...users.map((m) => m.generationRunId)]);
  const activeProviders = new Set(before.admissions.filter((row) => row.state === 'running').map((row) => row.providerId));
  if (activeProviders.size !== 1) throw Error('A06_ACTIVE_PROVIDER_REQUIRED');
  if (after.admissions.some((row) => (relevantTeams.has(row.teamId) || activeProviders.has(row.providerId)) && ['running', 'queued'].includes(row.state)))
    throw Error('A06_ADMISSION_LEASE_RETAINED');
  return {
    questionId: row.questionId,
    parentId: ids[0],
    leaderId: ids[1],
    workerId: ids[2],
    runIds: after.runs.map((r) => r.id),
    receiptIds: receipts.map((r) => r.value.receiptId),
    receiptOutcomes: receipts.map((r) => r.value.executionStatus),
    outcome,
    acceptedRequests: 4,
    upstreamClosed: true,
    noRedispatch: true,
  };
}
/** Dedicated packaged campaign: actual public UI/API; SQL is read-only. */
export async function verifyDialogueInterruptions(context, registerFixture) {
  let { page, client } = context;
  const { environment, signal, restartApp, mark = () => {} } = context;
  if (typeof registerFixture !== 'function' || typeof restartApp !== 'function') throw Error('A06_OWNERSHIP_REQUIRED');
  if (['DESKTOP', 'TEAM', 'PROVIDER'].some((key) => environment.env[`LILKA_EXECUTION_MAX_${key}`] !== '1')) throw Error('A06_CAP_ONE_REQUIRED');
  const report = {
    scenario: 'A06-dialogue-interruptions',
    status: 'running',
    lanes: [],
    coverage: { realUi: true, realSdkHttp: true, fileSqlite: true, realTools: true, realModels: false, realAcps: false },
  };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'dialogue-interruptions.json'), JSON.stringify(report, null, 2));
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  try {
    for (const lane of ['cancel', 'restart']) {
      const text = dialogueInterruptionText(lane);
      let parentId;
      const { Database } = await import('bun:sqlite');
      const readPending = () => {
        if (!parentId) return null;
        const db = new Database(databasePath, { readonly: true });
        try {
          return readDialogueRows(db, parentId, text, { state: 'pending', allowAbsent: true });
        } finally {
          db.close();
        }
      };
      const fixture = await startModelFixture({ scenario: dialogueInterruptionScript(readPending, text) });
      registerFixture(fixture);
      const workspace = path.join(environment.paths.workspaces, `a06-dialogue-${lane}`);
      await mkdir(workspace, { recursive: true });
      const seeded = await seedTeamQualitySmoke({ client, workspace, modelFixture: fixture });
      parentId = seeded.conversationId;
      await grantDialogueTools(client, seeded.agentId);
      await page.evaluate((route) => {
        location.hash = route;
      }, `#/projects/${seeded.projectId}/work?conversation=${parentId}`);
      const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
      await composer.waitFor({ state: 'visible', timeout: 20000 });
      await composer.fill(text.prompt);
      await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
      await fixture.waitForEvent((e) => e.type === 'barrier' && e.detail === 'a06-active-parent-answer-held', { timeoutMs: 20000 });
      const before = await readInterruptionSnapshot(databasePath, parentId, text);
      report.attempt = { lane, before };
      await save();
      mark(`a06-${lane}-pending-durable-and-provider-active`);
      const root = before.runs.find((run) => run.conversationId === parentId);
      if (!root) throw Error('A06_ROOT_RUN_MISSING');
      if (lane === 'cancel') {
        const result = await client.messageRouter.cancelConversationGeneration.mutate({ runId: root.id, conversationId: parentId });
        if (result.status !== 'cancelled') throw Error('A06_CANCEL_NOT_ACKNOWLEDGED');
      } else ({ page, client } = await restartApp({ termination: 'kill-owned' }));
      const terminal = await until(async () => {
        const after = await readTerminalInterruptionSnapshot(databasePath, before);
        report.attempt.after = after;
        const result = assertDialogueInterruption({ lane, before, after, events: fixture.events });
        const mounted = await recordDialogueResources({
          read: () => client.messageRouter.queryGenerationResourceDiagnostics.query(),
          save,
          attempt: report.attempt,
          phase: 'mounted-terminal-poll',
        });
        assertGenerationResourceDiagnostics(mounted);
        return result;
      }, signal);
      for (let tick = 0; tick < 15; tick++) {
        signal?.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 100));
        assertDialogueInterruption({ lane, before, after: await readTerminalInterruptionSnapshot(databasePath, before), events: fixture.events });
      }
      const restoreUrl = page.url();
      const resources = await detachDialogueForeground({
        page,
        read: () => client.messageRouter.queryGenerationResourceDiagnostics.query(),
        save,
        attempt: report.attempt,
        signal,
      });
      await captureDialogueResourcesBeforeAssert({
        read: () => client.messageRouter.queryGenerationResourceDiagnostics.query(),
        save,
        attempt: report.attempt,
        phase: 'post-detach-quiescence',
        requireNoConnections: true,
      });
      const foreground = report.attempt.foreground;
      if (lane === 'cancel') {
        await restoreDialogueForeground(page, restoreUrl, signal);
        assertDialogueInterruption({ lane, before, after: await readTerminalInterruptionSnapshot(databasePath, before), events: fixture.events });
        foreground.restoredForNextLane = true;
        foreground.restoredUrl = page.url();
      }
      report.lanes.push({ lane, status: 'passed', ...terminal, resources, foreground, events: fixture.events });
      await fixture.close();
      await save();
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
