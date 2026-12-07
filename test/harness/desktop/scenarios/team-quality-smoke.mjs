import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { establishLocalSession, messageText } from './quality-smoke.mjs';

export const TEAM_TEXT = Object.freeze({
  prompt: 'TEAM_FIXTURE_REQUEST',
  objective: 'TEAM_FIXTURE_OBJECTIVE',
  task: 'TEAM_FIXTURE_WORKER_TASK',
  worker: 'TEAM_FIXTURE_WORKER_RESULT',
  leader: 'TEAM_FIXTURE_LEADER_RESULT',
  final: 'TEAM_FIXTURE_PARENT_SYNTHESIS',
});
const call = (id, name, args) => ({ toolCall: { index: 0, id, name: 'execute_tool', arguments: JSON.stringify({ name, args }) } });
const containsToolResult = (text) => (request) => {
  if (!request.messages.some((message) => message.role === 'tool' && JSON.stringify(message.content).includes(text)))
    throw new Error(`TEAM_EXPECTED_TOOL_RESULT:${text}`);
};
/** Five strict HTTP requests; one worker means deterministic request arrival order. */
export function teamModelScenario(text = TEAM_TEXT) {
  const expect = { model: 'fixture-team-model', stream: true };
  return {
    id: 'real-team-single-worker',
    turns: [
      {
        id: 'parent-delegates',
        expect: {
          ...expect,
          lastUserMessage: text.prompt,
          validate(request) {
            if (!request.tools?.some((tool) => tool.function?.name === 'execute_tool')) throw new Error('TEAM_EXECUTE_TOOL_NOT_EXPOSED');
          },
        },
        chunks: [
          call('fixture-team-call', 'spawn_subagent_team', {
            leaderName: 'Fixture team leader',
            objective: text.objective,
            suggestedTasks: [text.task],
            leaderSystemPrompt: 'Delegate the task to one worker. Return the worker result in your synthesis.',
          }),
        ],
        finishReason: 'tool_calls',
      },
      {
        id: 'leader-delegates',
        expect: { ...expect, lastUserMessage: `## Objective\n${text.objective}\n\n## Suggested Tasks\n1. ${text.task}` },
        chunks: [
          call('fixture-worker-call', 'spawn_subagent', {
            name: 'Fixture team worker',
            prompt: text.task,
            systemPrompt: 'Return the deterministic worker result as text.',
          }),
        ],
        finishReason: 'tool_calls',
      },
      { id: 'worker-finishes', expect: { ...expect, lastUserMessage: text.task }, chunks: [{ barrier: 'worker-completion' }, { text: text.worker }] },
      { id: 'leader-synthesizes', expect: { ...expect, validate: containsToolResult(text.worker) }, chunks: [{ text: text.leader }] },
      { id: 'parent-synthesizes', expect: { ...expect, validate: containsToolResult(text.leader) }, chunks: [{ text: text.final }] },
    ],
  };
}

/** Independent file-SQLite oracle: exact child topology and completed durable delivery identities. */
export async function assertTeamDatabaseOracle(
  databasePath,
  parentId,
  workerResults = [{ prompt: TEAM_TEXT.task, result: TEAM_TEXT.worker }],
  expectedText = TEAM_TEXT,
  scope = {},
) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    if (Object.values(db.query('PRAGMA quick_check').get())[0] !== 'ok') throw new Error('TEAM_SQLITE_INTEGRITY');
    const children = (id) => db.query('SELECT id,parentConversationId FROM conversation_entity WHERE parentConversationId = ?').all(id);
    const leaders = children(parentId);
    if (leaders.length !== 1) throw new Error(`TEAM_EXPECTED_ONE_LEADER:${leaders.length}`);
    const workers = children(leaders[0].id);
    if (workers.length !== workerResults.length || workers.some((worker) => children(worker.id).length)) throw new Error('TEAM_EXPECTED_ONE_LEAF_WORKER');
    const messages = (id) =>
      db.query('SELECT id,role,content,lifecycleStatus,generationRunId,providerMetadata FROM message_entity WHERE conversationId = ? ORDER BY rowid').all(id);
    const cases = [
      [parentId, expectedText.final],
      [leaders[0].id, expectedText.leader],
      ...workerResults.map(({ prompt, result: expected }) => {
        const matching = workers.filter((worker) => messages(worker.id).some((row) => row.role === 'assistant' && messageText(row) === expected));
        if (matching.length !== 1) throw new Error(`TEAM_WORKER_CONTENT_IDENTITY:${expected}`);
        return [matching[0].id, expected, prompt];
      }),
    ];
    if (scope.projectId) {
      for (const id of [parentId, leaders[0].id, ...workers.map((worker) => worker.id)]) {
        if (db.query('SELECT projectId FROM conversation_entity WHERE id=?').get(id)?.projectId !== scope.projectId)
          throw new Error('TEAM_PROJECT_SCOPE_MISMATCH');
      }
    }
    const receipts = [];
    for (const [id, expected, expectedPrompt] of cases) {
      const rows = messages(id);
      const completed = rows.filter(
        (row) => row.role === 'assistant' && messageText(row) === expected && row.lifecycleStatus === 'completed' && row.generationRunId,
      );
      if (completed.length !== 1) throw new Error(`TEAM_DURABLE_COMPLETION_MISSING:${expected}`);
      if (id === parentId) {
        const run = db.query('SELECT status,conversationId FROM conversation_generation_run_entity WHERE id = ?').get(completed[0].generationRunId);
        if (run?.status !== 'completed' || run?.conversationId !== parentId) throw new Error('TEAM_PARENT_RUN_NOT_COMPLETED');
        continue;
      }
      const users = rows.filter((row) => row.role === 'user');
      if (users.length !== 1) throw new Error('TEAM_EXPECTED_ONE_CHILD_INPUT');
      const user = users[0];
      if (expectedPrompt !== undefined && messageText(user) !== expectedPrompt) throw new Error('TEAM_WORKER_INPUT_RESULT_MISMATCH');
      const receipt = JSON.parse(user?.providerMetadata ?? '{}').subagentDelivery;
      if (
        !receipt ||
        receipt.executionStatus !== 'completed' ||
        receipt.deliveryStatus !== 'received' ||
        receipt.messageId !== user.id ||
        receipt.receiptId !== user.generationRunId ||
        receipt.generationRunId !== user.generationRunId ||
        receipt.subagentId !== id
      )
        throw new Error('TEAM_CHILD_RECEIPT_INVALID');
      // Inline beginInline creates one run identity; finishInline persists the assistant with handle.generationRunId.
      if (completed[0].generationRunId !== receipt.generationRunId) throw new Error('TEAM_ASSISTANT_RECEIPT_RUN_MISMATCH');
      const stored = db.query('SELECT providerMetadata,conversationId FROM message_entity WHERE id = ?').get(receipt.sourceMessageId);
      const parentReceipt = JSON.parse(stored?.providerMetadata ?? '{}').subagentDeliveryReceipt;
      if (
        stored?.conversationId !== (id === leaders[0].id ? parentId : leaders[0].id) ||
        parentReceipt?.receiptId !== receipt.receiptId ||
        parentReceipt?.executionStatus !== 'completed' ||
        parentReceipt?.messageId !== receipt.messageId ||
        parentReceipt?.subagentId !== id ||
        parentReceipt?.generationRunId !== receipt.generationRunId
      )
        throw new Error('TEAM_PARENT_RECEIPT_INVALID');
      receipts.push(receipt.receiptId);
    }
    if (new Set(receipts).size !== receipts.length) throw new Error('TEAM_RECEIPT_ID_REUSED');
    return {
      conversations: 2 + workers.length,
      completedResults: 2 + workers.length,
      completedReceipts: receipts.length,
      parentId,
      leaderId: leaders[0].id,
      workerId: workers[0].id,
      workerIds: workers.map((worker) => worker.id),
    };
  } finally {
    db.close();
  }
}

export function createTeamQualitySmokeScenario({ seed, createFixtures }) {
  return async ({ page, client, environment, signal, mark = () => {} }) => {
    const { modelFixture } = await createFixtures({ environment, signal, scenario: teamModelScenario() });
    await establishLocalSession(page);
    const workspace = path.join(environment.paths.workspaces, 'team-quality-smoke');
    await mkdir(workspace, { recursive: true });
    const seeded = await seed({ client, workspace, modelFixture });
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?conversation=${seeded.conversationId}`);
    const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
    await composer.waitFor({ state: 'visible', timeout: 30000 });
    await composer.fill(TEAM_TEXT.prompt);
    await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
    await modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'worker-completion', { timeoutMs: 30000 });
    signal?.throwIfAborted();
    mark('team-worker-barrier-observed');
    modelFixture.releaseBarrier('worker-completion');
    await page.getByText(TEAM_TEXT.final, { exact: true }).last().waitFor({ state: 'visible', timeout: 30000 });
    let durable;
    const deadline = Date.now() + 30000;
    while (!durable) {
      signal?.throwIfAborted();
      try {
        durable = await assertTeamDatabaseOracle(environment.env.LILKA_DATABASE_PATH ?? path.join(environment.paths.data, 'lilka.db'), seeded.conversationId);
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    modelFixture.assertComplete();
    mark('team-durable-complete');
    return {
      status: 'passed',
      durable,
      coverage: {
        uiToBackend: true,
        realHttpAdapter: true,
        team: true,
        singleWorker: true,
        parallelWorkers: false,
        submitResult: false,
        cancellation: false,
        restart: false,
      },
    };
  };
}

export function fanoutTeamDefinition({ fanout = 4, namespace = '' } = {}) {
  if (![1, 4, 16, 40].includes(fanout) || !/^[A-Za-z0-9_-]{0,40}$/.test(namespace)) throw new Error('TEAM_FANOUT_CONFIG_INVALID');
  const text = namespace ? Object.fromEntries(Object.entries(TEAM_TEXT).map(([key, value]) => [key, `${value}_${namespace}`])) : TEAM_TEXT;
  const prefix = namespace ? `${namespace}:` : '';
  return {
    fanout,
    namespace,
    text,
    prefix,
    workers: Array.from({ length: fanout }, (_, index) => ({
      prompt: `${text.task}_${index + 1}`,
      result: `${text.worker}_${index + 1}`,
      turnId: `${prefix}worker-${index + 1}`,
      barrier: `${prefix}worker-${index + 1}-completion`,
    })),
  };
}

/** No arguments preserves the existing strict four-worker fixture contract. */
export function parallelTeamModelScenario(options = {}) {
  const definition = fanoutTeamDefinition(options);
  const { fanout, text, prefix } = definition;
  const scenario = teamModelScenario(text);
  const parent = scenario.turns[0];
  const leader = scenario.turns[1];
  const tasks = definition.workers.map((worker) => worker.prompt);
  const leaderPrompt = `## Objective\n${text.objective}\n\n## Suggested Tasks\n${tasks.map((task, index) => `${index + 1}. ${task}`).join('\n')}`;
  parent.chunks = [
    call('fixture-team-call', 'spawn_subagent_team', {
      leaderName: 'Fixture parallel leader',
      objective: text.objective,
      suggestedTasks: tasks,
      leaderSystemPrompt:
        fanout === 4
          ? 'Delegate four independent tasks concurrently and synthesize all worker results.'
          : `Delegate ${fanout} independent tasks concurrently and synthesize all worker results.`,
    }),
  ];
  parent.match = { lastUserMessage: text.prompt };
  leader.expect.lastUserMessage = leaderPrompt;
  leader.match = { lastUserMessage: leaderPrompt, after: ['parent-delegates'] };
  leader.chunks = tasks.map((task, index) => {
    const chunk = call(`fixture-worker-${index + 1}`, 'spawn_subagent', {
      name: `Fixture worker ${index + 1}`,
      prompt: task,
      systemPrompt: 'Return the deterministic worker result as text.',
    });
    chunk.toolCall.index = index;
    return chunk;
  });
  const workers = definition.workers.map((worker, index) => ({
    id: `worker-${index + 1}`,
    match: { lastUserMessage: worker.prompt, after: ['leader-delegates'] },
    expect: { model: 'fixture-team-model', stream: true, lastUserMessage: worker.prompt },
    chunks: [{ barrier: `worker-${index + 1}-completion` }, { text: worker.result }],
  }));
  const synthesis = {
    id: 'leader-synthesizes',
    match: { lastUserMessage: leaderPrompt, after: workers.map((worker) => worker.id) },
    expect: {
      model: 'fixture-team-model',
      stream: true,
      validate(request) {
        for (const worker of definition.workers) {
          const escaped = worker.result.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (
            !request.messages.some(
              (message) => message.role === 'tool' && new RegExp(`(?:^|[^A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`).test(JSON.stringify(message.content)),
            )
          )
            throw new Error(`TEAM_EXPECTED_TOOL_RESULT:${worker.result}`);
        }
      },
    },
    chunks: [{ text: text.leader }],
  };
  const final = scenario.turns[4];
  final.match = { lastUserMessage: text.prompt, after: ['leader-synthesizes'] };
  const turns = [parent, leader, ...workers, synthesis, final];
  if (prefix)
    for (const turn of turns) {
      turn.id = prefix + turn.id;
      if (turn.match?.after) turn.match.after = turn.match.after.map((id) => prefix + id);
      for (const chunk of turn.chunks) if (chunk.barrier) chunk.barrier = prefix + chunk.barrier;
    }
  return {
    id: !prefix && fanout === 4 ? 'real-team-four-workers' : `real-team-${fanout}-workers-${definition.namespace || 'single'}`,
    dispatch: 'matched',
    turns,
  };
}

export function createParallelTeamQualitySmokeScenario({ seed, createFixtures, workspaceName = 'parallel-team-quality-smoke' }) {
  if (typeof workspaceName !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(workspaceName)) throw new Error('TEAM_WORKSPACE_NAME_INVALID');
  return async ({ page, client, environment, signal, mark = () => {} }) => {
    const { modelFixture } = await createFixtures({ environment, signal, scenario: parallelTeamModelScenario() });
    await establishLocalSession(page);
    const workspace = path.join(environment.paths.workspaces, workspaceName);
    await mkdir(workspace, { recursive: true });
    const seeded = await seed({ client, workspace, modelFixture });
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?conversation=${seeded.conversationId}`);
    const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
    await composer.waitFor({ state: 'visible', timeout: 30000 });
    await composer.fill(TEAM_TEXT.prompt);
    await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
    await Promise.all(
      [1, 2, 3, 4].map((index) =>
        modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === `worker-${index}-completion`, { timeoutMs: 30000 }),
      ),
    );
    signal?.throwIfAborted();
    const overlap = modelFixture.events.filter((event) => event.type === 'barrier' && event.turnId?.startsWith('worker-'));
    if (overlap.length !== 4 || modelFixture.events.some((event) => event.type === 'completed' && event.turnId?.startsWith('worker-')))
      throw new Error('TEAM_FOUR_WORKER_OVERLAP_NOT_PROVEN');
    mark('team-four-workers-simultaneously-blocked');
    for (let index = 1; index <= 4; index++) modelFixture.releaseBarrier(`worker-${index}-completion`);
    await page.getByText(TEAM_TEXT.final, { exact: true }).last().waitFor({ state: 'visible', timeout: 30000 });
    let durable;
    const deadline = Date.now() + 30000;
    while (!durable) {
      signal?.throwIfAborted();
      try {
        durable = await assertTeamDatabaseOracle(
          environment.env.LILKA_DATABASE_PATH ?? path.join(environment.paths.data, 'lilka.db'),
          seeded.conversationId,
          [1, 2, 3, 4].map((index) => ({ prompt: `${TEAM_TEXT.task}_${index}`, result: `${TEAM_TEXT.worker}_${index}` })),
        );
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    modelFixture.assertComplete();
    return {
      status: 'passed',
      durable,
      overlap,
      coverage: { uiToBackend: true, realHttpAdapter: true, team: true, parallelWorkers: 4, cancellation: false, restart: false, subprocessWorkers: false },
    };
  };
}

export function fanoutCampaignModelScenario({ fanout = 4, teams = 1 } = {}) {
  if (![1, 2].includes(teams)) throw new Error('TEAM_CAMPAIGN_CONFIG_INVALID');
  const definitions = Array.from({ length: teams }, (_, index) => fanoutTeamDefinition({ fanout, namespace: teams === 1 ? '' : `team${index + 1}` }));
  const turns = definitions.flatMap((definition) => {
    const scenario = parallelTeamModelScenario(definition);
    if (teams === 2) {
      scenario.turns[0].chunks.unshift({ barrier: `${definition.prefix}parent-start` });
      scenario.turns[1].chunks.unshift({ barrier: `${definition.prefix}leader-start` });
    }
    return scenario.turns;
  });
  return { id: `real-team-campaign-${teams}x${fanout}`, dispatch: 'matched', turns };
}

/** Event identities, not request order, define each wave. Providers may grant any worker. */
export function inspectFanoutAdmission(events, definitions, { providerCap = 4, teamCap = 4 } = {}) {
  const owners = new Map(
    definitions.flatMap((definition) => [
      ...definition.workers.map((worker) => [worker.turnId, definition.namespace || 'single']),
      ...['parent-delegates', 'leader-delegates', 'leader-synthesizes', 'parent-synthesizes'].map((id) => [
        definition.prefix + id,
        definition.namespace || 'single',
      ]),
    ]),
  );
  const workerIds = new Set(definitions.flatMap((definition) => definition.workers.map((worker) => worker.turnId)));
  const active = new Set(),
    completed = new Set(),
    allActive = new Set(),
    allCompleted = new Set();
  let peak = 0,
    providerPeak = 0;
  const peakByTeam = {};
  for (const event of events) {
    if (!owners.has(event.turnId)) continue;
    if (event.type === 'accepted') {
      if (allActive.has(event.turnId) || allCompleted.has(event.turnId)) throw new Error('TEAM_WORKER_DISPATCH_DUPLICATE');
      allActive.add(event.turnId);
      if (workerIds.has(event.turnId)) active.add(event.turnId);
    }
    if (['cancelled', 'disconnected', 'error-response', 'unexpected'].includes(event.type)) throw new Error(`TEAM_WORKER_UNEXPECTED_TERMINAL:${event.type}`);
    if (event.type === 'completed') {
      if (!allActive.delete(event.turnId)) throw new Error('TEAM_WORKER_COMPLETION_WITHOUT_ADMISSION');
      allCompleted.add(event.turnId);
      if (workerIds.has(event.turnId)) {
        active.delete(event.turnId);
        completed.add(event.turnId);
      }
    }
    peak = Math.max(peak, active.size);
    providerPeak = Math.max(providerPeak, allActive.size);
    if (allActive.size > providerCap) throw new Error('TEAM_PROVIDER_RUNNING_CAP_EXCEEDED');
    for (const team of new Set(owners.values())) {
      const count = [...allActive].filter((id) => owners.get(id) === team).length;
      peakByTeam[team] = Math.max(peakByTeam[team] ?? 0, count);
      if (count > teamCap) throw new Error('TEAM_SCOPED_RUNNING_CAP_EXCEEDED');
    }
  }
  return { active: [...active], completed: [...completed], peak, providerPeak, peakByTeam };
}

async function campaignAdmissionSnapshot(databasePath, parentIds, { providerCap, teamCap }, heldCount) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const rootRuns = parentIds.map(
      (id) => db.query('SELECT id FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid DESC LIMIT 1').get(id)?.id,
    );
    if (rootRuns.some((id) => !id)) throw new Error('TEAM_ADMISSION_ROOT_RUN_MISSING');
    const rows = db
      .query(
        `SELECT teamId,providerId,count(*) running FROM execution_admission_state WHERE state='running' AND teamId IN (${rootRuns.map(() => '?').join(',')}) GROUP BY teamId,providerId`,
      )
      .all(...rootRuns);
    const byProvider = {},
      byTeam = {};
    for (const row of rows) {
      byProvider[row.providerId] = (byProvider[row.providerId] ?? 0) + Number(row.running);
      byTeam[row.teamId] = (byTeam[row.teamId] ?? 0) + Number(row.running);
    }
    if (Object.values(byProvider).some((count) => count > providerCap) || Object.values(byTeam).some((count) => count > teamCap))
      throw new Error('TEAM_SQLITE_RUNNING_CAP_EXCEEDED');
    if (Object.values(byProvider).reduce((sum, count) => sum + count, 0) !== heldCount) throw new Error('TEAM_SQLITE_RUNNING_OWNERSHIP_MISMATCH');
    if (Object.keys(byProvider).length !== 1) throw new Error('TEAM_EXPECTED_SHARED_PROVIDER');
    return { rootRuns, byProvider, byTeam };
  } finally {
    db.close();
  }
}

/** Drives any admitted workers in waves, proving caps and progress for both backlogged teams. */
export async function releaseFanoutWorkerWaves(
  fixture,
  definitions,
  { providerCap = 4, teamCap = 4, signal, timeoutMs = 120_000, onWave = async () => {} } = {},
) {
  if (!Number.isSafeInteger(providerCap) || providerCap < 1 || providerCap > 4 || !Number.isSafeInteger(teamCap) || teamCap < 1 || teamCap > providerCap)
    throw new Error('TEAM_RUNNING_CAP_CONFIG_INVALID');
  const all = definitions.flatMap((definition) => definition.workers);
  const released = new Set();
  const waves = [];
  const deadline = Date.now() + timeoutMs;
  while (released.size < all.length) {
    signal?.throwIfAborted();
    const remaining = definitions.map((definition) => ({ definition, workers: definition.workers.filter((worker) => !released.has(worker.turnId)) }));
    const desired = Math.min(
      providerCap,
      remaining.reduce((sum, team) => sum + Math.min(teamCap, team.workers.length), 0),
    );
    let held;
    while (true) {
      signal?.throwIfAborted();
      const state = inspectFanoutAdmission(fixture.events, definitions, { providerCap, teamCap });
      held = all.filter(
        (worker) =>
          !released.has(worker.turnId) &&
          fixture.events.some((event) => event.type === 'barrier' && event.turnId === worker.turnId && event.detail === worker.barrier),
      );
      if (held.length === desired) break;
      if (held.length > desired || state.completed.some((id) => !released.has(id))) throw new Error('TEAM_WORKER_WAVE_BYPASSED_BARRIER');
      const cursor = fixture.events.length;
      const timeout = deadline - Date.now();
      if (timeout <= 0) throw new Error('TEAM_WORKER_WAVE_DEADLINE');
      await fixture.waitForEvent((event) => event.sequence >= cursor && all.some((worker) => worker.turnId === event.turnId), { timeoutMs: timeout });
    }
    if (definitions.length > 1 && remaining.every((team) => team.workers.length > 0)) {
      for (const team of remaining)
        if (!held.some((worker) => team.workers.some((candidate) => candidate.turnId === worker.turnId))) throw new Error('TEAM_BACKLOGGED_TEAM_NO_PROGRESS');
    }
    const wave = {
      index: waves.length,
      turnIds: held.map((worker) => worker.turnId),
      teams: remaining.map((team) => ({
        namespace: team.definition.namespace,
        admitted: held.filter((worker) => team.workers.some((candidate) => candidate.turnId === worker.turnId)).length,
        remainingBefore: team.workers.length,
      })),
    };
    await onWave(wave);
    for (const worker of held) {
      released.add(worker.turnId);
      fixture.releaseBarrier(worker.barrier);
    }
    await Promise.all(
      held.map((worker) =>
        fixture.waitForEvent((event) => event.turnId === worker.turnId && event.type === 'completed', { timeoutMs: Math.max(1, deadline - Date.now()) }),
      ),
    );
    inspectFanoutAdmission(fixture.events, definitions, { providerCap, teamCap });
    waves.push(wave);
  }
  const state = inspectFanoutAdmission(fixture.events, definitions, { providerCap, teamCap });
  if (
    state.active.length ||
    state.completed.length !== all.length ||
    state.peak !== Math.min(providerCap, definitions.length * Math.min(teamCap, definitions[0].fanout))
  )
    throw new Error('TEAM_WORKER_CAMPAIGN_INCOMPLETE');
  return { ...state, waves };
}

/** UI → normal team tools → shared real HTTP adapter → SQLite. No injected executor. */
export function createFanoutTeamQualitySmokeScenario({ seed, createFixtures, fanout = 4, teams = 1, providerCap = 4, teamCap = teams === 2 ? 2 : 4 }) {
  const definitions = Array.from({ length: teams }, (_, index) => fanoutTeamDefinition({ fanout, namespace: teams === 1 ? '' : `team${index + 1}` }));
  const scenario = fanoutCampaignModelScenario({ fanout, teams });
  return async ({ page, client, environment, signal, mark = () => {} }) => {
    const { modelFixture } = await createFixtures({ environment, signal, scenario });
    await establishLocalSession(page);
    const seeded = [];
    for (const definition of definitions) {
      const workspace = path.join(environment.paths.workspaces, `fanout-${fanout}-${definition.namespace || 'single'}`);
      await mkdir(workspace, { recursive: true });
      const item = await seed({ client, workspace, modelFixture, reuseModelId: seeded[0]?.modelId });
      if (seeded.length && (!item.modelId || item.modelId !== seeded[0].modelId)) throw new Error('TEAM_SHARED_MODEL_SEED_REQUIRED');
      seeded.push(item);
      await page.evaluate((route) => {
        location.hash = route;
      }, `#/projects/${item.projectId}/work?conversation=${item.conversationId}`);
      const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
      await composer.waitFor({ state: 'visible', timeout: 30_000 });
      await composer.fill(definition.text.prompt);
      await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
      if (teams === 2)
        await modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === `${definition.prefix}parent-start`, { timeoutMs: 30_000 });
    }
    if (teams === 2) {
      for (const definition of definitions) modelFixture.releaseBarrier(`${definition.prefix}parent-start`);
      await Promise.all(
        definitions.map((definition) =>
          modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === `${definition.prefix}leader-start`, { timeoutMs: 30_000 }),
        ),
      );
      for (const definition of definitions) modelFixture.releaseBarrier(`${definition.prefix}leader-start`);
    }
    const databasePath = environment.env.LILKA_DATABASE_PATH ?? path.join(environment.paths.data, 'lilka.db');
    const admissions = [];
    const overlap = await releaseFanoutWorkerWaves(modelFixture, definitions, {
      providerCap,
      teamCap,
      signal,
      onWave: async (wave) => {
        admissions.push(
          await campaignAdmissionSnapshot(
            databasePath,
            seeded.map((item) => item.conversationId),
            { providerCap, teamCap },
            wave.turnIds.length,
          ),
        );
        mark(`team-${teams}x${fanout}-wave-${wave.index}-held`);
      },
    });
    const durable = [];
    for (let index = 0; index < seeded.length; index++) {
      const item = seeded[index],
        definition = definitions[index];
      await page.evaluate((route) => {
        location.hash = route;
      }, `#/projects/${item.projectId}/work?conversation=${item.conversationId}`);
      await page.getByText(definition.text.final, { exact: true }).last().waitFor({ state: 'visible', timeout: 30_000 });
      const deadline = Date.now() + 30_000;
      while (true) {
        signal?.throwIfAborted();
        try {
          durable.push(await assertTeamDatabaseOracle(databasePath, item.conversationId, definition.workers, definition.text, { projectId: item.projectId }));
          break;
        } catch (error) {
          if (Date.now() >= deadline) throw error;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
    }
    modelFixture.assertComplete();
    const finalAdmission = inspectFanoutAdmission(modelFixture.events, definitions, { providerCap, teamCap });
    return {
      status: 'passed',
      finalAdmission,
      fanout,
      teams,
      providerCap,
      teamCap,
      overlap,
      admissions,
      durable,
      expectedHttpRequests: teams * (fanout + 4),
      coverage: {
        uiToBackend: true,
        realHttpAdapter: true,
        independentSqliteOracle: true,
        exactWorkerResultsAndReceipts: true,
        sharedProvider: true,
        twoProjects: teams === 2,
        fairness: teams === 2 ? 'both-backlogged-teams-progress-under-explicit-team-cap' : false,
        subprocessWorkers: false,
        cancellation: false,
        restart: false,
      },
    };
  };
}
