import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

export function messageText(message) {
  let content = message.content;
  if (typeof content === 'string') {
    try {
      content = JSON.parse(content);
    } catch {
      return content;
    }
  }
  if (Array.isArray(content))
    return content
      .filter((part) => part.type === 'text')
      .map((part) => part.text ?? '')
      .join('');
  return typeof content === 'string' ? content : '';
}

export function assertConversationOracle(messages, turns) {
  if (!Array.isArray(messages)) throw new Error('Conversation message collection missing');
  const users = messages.filter((message) => message.role === 'user');
  const assistants = messages.filter((message) => message.role === 'assistant');
  if (messages.length !== turns.length * 2 || users.length !== turns.length || assistants.length !== turns.length)
    throw new Error(`Expected exactly ${turns.length} user/assistant turns; got ${users.length}/${assistants.length}`);
  for (let index = 0; index < turns.length; index++) {
    if (messages[index * 2].role !== 'user' || messages[index * 2 + 1].role !== 'assistant') throw new Error(`Message order mismatch at turn ${index + 1}`);
    if (messageText(users[index]) !== turns[index].prompt) throw new Error(`User content mismatch at turn ${index + 1}`);
    if (messageText(assistants[index]) !== turns[index].expected) throw new Error(`Assistant content mismatch at turn ${index + 1}`);
    if (assistants[index].lifecycleStatus !== 'completed') throw new Error(`Assistant ${index + 1} is not durably completed`);
    if (!assistants[index].generationRunId) throw new Error(`Assistant ${index + 1} has no generation run identity`);
  }
  return { users: users.length, assistants: assistants.length, completed: true };
}

async function waitUntil(operation, signal, timeoutMs = 30_000) {
  const started = performance.now();
  let lastError;
  while (performance.now() - started < timeoutMs) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw lastError ?? new Error('Oracle deadline exceeded');
}

/** Session seam only: existing local-account storage, never replacement of generation state. */
export async function establishLocalSession(page) {
  await page.evaluate(() =>
    localStorage.setItem('lilka:mock-user', JSON.stringify({ name: 'Hermetic QA', email: 'hermetic-qa@lilka.local', provider: 'email' })),
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  return { kind: 'existing-local-account-storage-seam', validatesCloudAuth: false };
}

export async function sendTwoTurnsThroughUi({ page, client, projectId, conversationId, turns, signal, mark = () => {}, historyOracleMode = 'paged' }) {
  if (turns.length !== 2) throw new Error('Quality smoke requires exactly two scripted turns');
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${projectId}/work?conversation=${conversationId}`);
  const timings = [];
  for (const [index, turn] of turns.entries()) {
    signal?.throwIfAborted();
    const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
    await composer.waitFor({ state: 'visible', timeout: 30_000 });
    await composer.fill(turn.prompt);
    const sentAt = performance.now();
    mark(`turn-${index + 1}-ui-submit`);
    await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
    await page.getByText(turn.expected, { exact: true }).last().waitFor({ state: 'visible', timeout: 30_000 });
    const visibleAt = performance.now();
    await waitUntil(async () => {
      if (historyOracleMode === 'legacy') {
        const conversation = await client.conversationRouter.queryConversationById.query({ id: conversationId });
        return assertConversationOracle(conversation.messages, turns.slice(0, index + 1));
      }
      if (historyOracleMode !== 'paged') throw new Error('UNKNOWN_HISTORY_ORACLE_DIALECT');
      const window = await client.messageRouter.queryConversationMessagesPage.query({ conversationId, limit: 100 });
      return assertConversationOracle(window.messages, turns.slice(0, index + 1));
    }, signal);
    timings.push({
      turn: index + 1,
      submitToVisibleMs: visibleAt - sentAt,
      submitToDurableObservedMs: performance.now() - sentAt,
      clockDomain: 'orchestrator-performance-now',
      visibilityIsNotPaint: true,
    });
    mark(`turn-${index + 1}-durable-observed`);
  }
  return timings;
}

export async function assertFileDatabaseOracle(databasePath, cases) {
  const handle = await open(databasePath, 'r');
  const bytes = Buffer.alloc(16);
  try {
    await handle.read(bytes, 0, bytes.length, 0);
  } finally {
    await handle.close();
  }
  const header = bytes.toString('binary');
  if (header !== 'SQLite format 3\0') throw new Error('Expected a real SQLite file, not an in-memory test database');
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const integrity = db.query('PRAGMA quick_check').get();
    if (Object.values(integrity)[0] !== 'ok') throw new Error('Isolated SQLite quick_check failed');
    return cases.map(({ conversationId, turns }) => {
      // rowid preserves insertion order for equal createdAt values in this isolated smoke.
      const messages = db
        .query('SELECT role,content,lifecycleStatus,generationRunId FROM message_entity WHERE conversationId = ? ORDER BY rowid')
        .all(conversationId);
      return { conversationId, ...assertConversationOracle(messages, turns) };
    });
  } finally {
    db.close();
  }
}

/** Fixture boundaries are real HTTP/stdio; seed must call actual product APIs. */
export function createQualitySmokeScenario({ seed, modelFixture, acpFixture, createFixtures, httpTurns, acpTurns, historyOracleMode = 'paged' }) {
  if (typeof seed !== 'function' || (!createFixtures && (!modelFixture || !acpFixture)) || !httpTurns || !acpTurns)
    throw new Error('Real API seed and both scripted fixtures are required');
  return async ({ page, client, environment, signal, mark }) => {
    // Late creation avoids expiring the ACP fixture watchdog during app bootstrap.
    const fixtures = createFixtures ? await createFixtures({ environment, signal }) : { modelFixture, acpFixture };
    const { modelFixture: http, acpFixture: acp } = fixtures;
    if (!http || !acp) throw new Error('Both scripted external boundaries are mandatory');
    const session = await establishLocalSession(page);
    const workspace = path.join(environment.paths.workspaces, 'quality-smoke');
    await mkdir(workspace, { recursive: true });
    const seeded = await seed({ client, workspace, modelFixture: http, acpFixture: acp });
    const timings = {};
    for (const [kind, turns] of [
      ['http', httpTurns],
      ['acp', acpTurns],
    ]) {
      if (!seeded[kind]?.conversationId) throw new Error(`Missing ${kind} conversation from API seed`);
      timings[kind] = await sendTwoTurnsThroughUi({
        page,
        client,
        projectId: seeded.projectId,
        conversationId: seeded[kind].conversationId,
        turns,
        signal,
        mark,
        historyOracleMode,
      });
    }
    http.assertComplete();
    if (typeof acp.assertScriptComplete !== 'function') throw new Error('ACP global script oracle is required for multi-process UI smoke');
    await waitUntil(() => acp.assertScriptComplete(), signal);
    const protocolErrors = (acp.events ?? []).filter((event) => event.type === 'protocol-error');
    if (protocolErrors.length) throw new Error(`ACP fixture protocol errors: ${protocolErrors.length}`);
    const completedTurns = (acp.events ?? []).filter((event) => event.type === 'turn-complete' && !event.cancelled);
    if (completedTurns.length !== 2) throw new Error(`Expected exactly two ACP fixture completions, got ${completedTurns.length}`);
    const cases = [
      { conversationId: seeded.http.conversationId, turns: httpTurns },
      { conversationId: seeded.acp.conversationId, turns: acpTurns },
    ];
    const databasePath = environment.env.LILKA_DATABASE_PATH ?? path.join(environment.paths.data, 'lilka.db');
    const durable = await assertFileDatabaseOracle(databasePath, cases);
    return {
      status: 'passed',
      fixtureScope: { projectId: seeded.projectId, workspace },
      coverage: {
        httpTurns: 2,
        acpTurns: 2,
        realBackend: true,
        sqliteFile: true,
        realProviderAdapter: true,
        tools: false,
        teams: false,
        nativeCapture: false,
        cloudAuth: false,
      },
      session,
      timings,
      durable,
    };
  };
}
