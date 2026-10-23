import { isDeepStrictEqual } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { establishLocalSession } from './quality-smoke.mjs';
import { teamModelScenario, assertTeamDatabaseOracle } from './team-quality-smoke.mjs';

export const DIALOGUE_TEXT = Object.freeze({
  prompt: 'DIALOGUE_PARENT_REQUEST',
  objective: 'DIALOGUE_TEAM_OBJECTIVE',
  task: 'DIALOGUE_WORKER_TASK',
  question: 'DIALOGUE_WHICH_CONTRACT?',
  context: 'DIALOGUE_SYNTHETIC_CONTEXT',
  answer: 'DIALOGUE_USE_CONTRACT_V1',
  worker: 'DIALOGUE_WORKER_RESUMED_WITH_V1',
  leader: 'DIALOGUE_LEADER_SYNTHESIS_V1',
  final: 'DIALOGUE_PARENT_FINAL_V1',
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const call = (id, name, args) => ({ toolCall: { index: 0, id, name: 'execute_tool', arguments: JSON.stringify({ name, args }) } });
export function dialogueAnswerPrompt(record, text = DIALOGUE_TEXT) {
  return `[dialogue-source questionId=${record.questionId} subagentId=${record.subagentId}]\nOne of your workers is blocked and asked you this question:\n\n"${text.question}"\n\nAdditional context from the worker:\n${text.context}\n\nAnswer the question directly and concisely so the worker can continue. Reply with ONLY the answer text — do not call any tools.`;
}
export function dialogueResumePrompt(text = DIALOGUE_TEXT) {
  return `Answer from your parent agent to your question "${text.question}":\n\n${text.answer}\n\nContinue your task using this answer. Call submit_result when finished.`;
}
/** Independently reads durable ownership; never imports the product coordinator/template. */
export async function readDialogueDatabaseOracle(databasePath, parentId, text = DIALOGUE_TEXT, { state = 'pending', allowAbsent = false } = {}) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    return readDialogueRows(db, parentId, text, { state, allowAbsent });
  } finally {
    db.close();
  }
}
export function readDialogueRows(db, parentId, text = DIALOGUE_TEXT, { state = 'pending', allowAbsent = false } = {}) {
  const exists = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='subagent_dialogue_record'").get();
  if (!exists) {
    if (allowAbsent) return null;
    throw Error('DIALOGUE_DURABLE_TABLE_MISSING');
  }
  // Restrict to this unique synthetic question, then reject foreign owner rather than accepting it.
  const rows = db
    .query("SELECT questionId,runId,subagentId,state,payload,outcome FROM subagent_dialogue_record WHERE json_extract(payload,'$.question')=? LIMIT 2")
    .all(text.question);
  if (!rows.length && allowAbsent) return null;
  if (rows.length !== 1) throw Error('DIALOGUE_EXPECTED_EXACTLY_ONE_QUESTION');
  const row = rows[0],
    payload = JSON.parse(row.payload);
  if (
    !uuid.test(row.questionId) ||
    !uuid.test(row.subagentId) ||
    payload.questionId !== row.questionId ||
    payload.runId !== row.runId ||
    payload.subagentId !== row.subagentId ||
    payload.question !== text.question ||
    payload.context !== text.context
  )
    throw Error('DIALOGUE_QUESTION_IDENTITY_OR_CONTENT');
  const worker = db.query('SELECT id,parentConversationId,projectId FROM conversation_entity WHERE id=?').get(row.subagentId);
  const leader = worker && db.query('SELECT id,parentConversationId,projectId FROM conversation_entity WHERE id=?').get(worker.parentConversationId);
  const parent = db.query('SELECT id,projectId FROM conversation_entity WHERE id=?').get(parentId);
  if (
    !worker ||
    !leader ||
    !parent ||
    leader.parentConversationId !== parentId ||
    worker.projectId !== parent.projectId ||
    leader.projectId !== parent.projectId
  )
    throw Error('DIALOGUE_WRONG_OWNER_OR_PROJECT');
  const inputs = db
    .query("SELECT id,generationRunId,providerMetadata FROM message_entity WHERE conversationId=? AND role='user' ORDER BY rowid LIMIT 2")
    .all(leader.id);
  if (inputs.length !== 1 || inputs[0].generationRunId !== row.runId) throw Error('DIALOGUE_WRONG_LEADER_RUN');
  const receipt = JSON.parse(inputs[0].providerMetadata ?? '{}').subagentDelivery;
  if (receipt?.subagentId !== leader.id || receipt?.generationRunId !== row.runId) throw Error('DIALOGUE_PARENT_PROVENANCE_MISSING');
  if (row.state !== state) throw Error(`DIALOGUE_STATE:${row.state}:${state}`);
  if (state === 'pending' && row.outcome !== null) throw Error('DIALOGUE_PREMATURE_OUTCOME');
  if (state === 'answered') {
    const outcome = JSON.parse(row.outcome ?? 'null');
    if (outcome?.status !== 'answered' || outcome.answer !== text.answer) throw Error('DIALOGUE_ANSWER_OUTCOME_MISMATCH');
  }
  return {
    questionId: row.questionId,
    subagentId: row.subagentId,
    runId: row.runId,
    state: row.state,
    leaderId: leader.id,
    parentId,
    projectId: parent.projectId,
    question: text.question,
    context: text.context,
  };
}

/** Getter owns only the exact durable IDs; shared matcher remains strict string equality. */
export function dialogueTeamModelScenario(readPending, text = DIALOGUE_TEXT) {
  let observedQuestion;
  const pendingRecord = () => {
    const record = readPending();
    if (record) observedQuestion = record;
    return record;
  };
  const base = teamModelScenario(text),
    parent = base.turns[0],
    leader = base.turns[1],
    synthesis = base.turns[3],
    final = base.turns[4];
  const common = { model: 'fixture-team-model', stream: true };
  parent.match = { lastUserMessage: text.prompt };
  leader.match = { lastUserMessage: leader.expect.lastUserMessage, after: ['parent-delegates'] };
  const pendingMatch = {
    after: ['worker-asks'],
    get lastUserMessage() {
      const record = pendingRecord();
      return record ? dialogueAnswerPrompt(record, text) : '__DIALOGUE_DURABLE_PENDING_NOT_READY__';
    },
  };
  const answer = {
    id: 'leader-answers',
    match: pendingMatch,
    expect: {
      ...common,
      validate(request) {
        const record = pendingRecord();
        const expected = record && dialogueAnswerPrompt(record, text);
        if (!expected || request.messages.findLast((message) => message.role === 'user')?.content !== expected)
          throw Error('DIALOGUE_EXACT_PARENT_ANSWER_PROMPT');
      },
    },
    chunks: [{ barrier: 'dialogue-pending-question' }, { text: text.answer }],
  };
  const asks = {
    id: 'worker-asks',
    match: { lastUserMessage: text.task, after: ['leader-delegates'] },
    expect: {
      ...common,
      lastUserMessage: text.task,
      validate(request) {
        if (!request.tools?.some((tool) => tool.function?.name === 'execute_tool')) throw Error('DIALOGUE_WORKER_EXECUTE_TOOL_NOT_EXPOSED');
      },
    },
    chunks: [call('dialogue-ask-call', 'ask_parent', { question: text.question, context: text.context })],
    finishReason: 'tool_calls',
  };
  const resumes = {
    id: 'worker-resumes',
    match: { lastUserMessage: text.task, after: ['leader-answers'] },
    expect: {
      ...common,
      lastUserMessage: text.task,
      validate(request) {
        if (!request.messages.some((message) => message.role === 'user' && message.content === text.task)) throw Error('DIALOGUE_WORKER_ORIGINAL_CONTEXT_LOST');
        const result = request.messages.findLast((message) => message.role === 'tool');
        let output;
        try {
          output = JSON.parse(result?.content);
        } catch {
          throw Error('DIALOGUE_WORKER_PARENT_TOOL_RESULT_INVALID');
        }
        if (
          result?.tool_call_id !== 'dialogue-ask-call' ||
          !observedQuestion ||
          !isDeepStrictEqual(output, {
            text: text.answer,
            dialogue: { questionId: observedQuestion.questionId, runId: observedQuestion.runId, subagentId: observedQuestion.subagentId, status: 'answered' },
          })
        )
          throw Error('DIALOGUE_WORKER_PARENT_TOOL_RESULT_PROVENANCE_MISMATCH');
      },
    },
    chunks: [{ barrier: 'dialogue-answered-worker-resume' }, call('dialogue-submit-call', 'submit_result', { result: text.worker })],
    finishReason: 'tool_calls',
  };
  synthesis.match = { lastUserMessage: leader.expect.lastUserMessage, after: ['worker-resumes'] };
  final.match = { lastUserMessage: text.prompt, after: ['leader-synthesizes'] };
  return { id: 'SC14-SC17-real-nested-dialogue-cap-one', dispatch: 'matched', turns: [parent, leader, asks, answer, resumes, synthesis, final] };
}
async function until(operation, signal) {
  const end = Date.now() + 30000;
  let last;
  while (Date.now() < end) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw last ?? Error('DIALOGUE_ORACLE_DEADLINE');
}
export async function grantDialogueTools(client, agentId) {
  const tools = await client.toolRouter.queryTools.query();
  if (!Array.isArray(tools)) throw Error('DIALOGUE_TOOL_CATALOG_INVALID');
  const names = ['spawn_subagent_team', 'spawn_subagent', 'ask_parent', 'submit_result'];
  const permissions = names.map((name) => {
    const matches = tools.filter((tool) => tool.name === name);
    if (matches.length !== 1) throw Error(`DIALOGUE_REQUIRED_TOOL_MISSING_OR_AMBIGUOUS:${name}`);
    return { kind: 'tool', toolId: matches[0].id };
  });
  await client.agentRouter.updateAgent.mutate({ id: agentId, toolCallPermissions: permissions });
  return names;
}
export function createDialogueTeamQualitySmokeScenario({ seed, createFixtures }) {
  return async ({ page, client, environment, signal, mark = () => {} }) => {
    const admission = Object.fromEntries(['DESKTOP', 'TEAM', 'PROVIDER'].map((key) => [key, environment.env[`LILKA_EXECUTION_MAX_${key}`]]));
    if (Object.values(admission).some((value) => value !== '1')) throw Error('DIALOGUE_MINIMUM_ADMISSION_CAP_ONE_REQUIRED');
    const databasePath = environment.env.LILKA_DATABASE_PATH;
    if (!databasePath) throw Error('DIALOGUE_SQLITE_FILE_REQUIRED');
    let parentId;
    const { Database } = await import('bun:sqlite');
    const readPending = () => {
      if (!parentId) return null;
      const db = new Database(databasePath, { readonly: true });
      try {
        return readDialogueRows(db, parentId, DIALOGUE_TEXT, { state: 'pending', allowAbsent: true });
      } finally {
        db.close();
      }
    };
    const scenario = dialogueTeamModelScenario(readPending),
      { modelFixture } = await createFixtures({ environment, signal, scenario });
    const evidence = { status: 'running', admission, expectedHttpRequests: 7, barriers: [], durable: null };
    const save = () => writeFile(path.join(environment.paths.artifacts, 'dialogue-team.json'), JSON.stringify(evidence, null, 2));
    try {
      await establishLocalSession(page);
      const workspace = path.join(environment.paths.workspaces, 'dialogue-team');
      await mkdir(workspace, { recursive: true });
      const seeded = await seed({ client, workspace, modelFixture });
      parentId = seeded.conversationId;
      evidence.grantedTools = await grantDialogueTools(client, seeded.agentId);
      await page.evaluate((route) => {
        location.hash = route;
      }, `#/projects/${seeded.projectId}/work?conversation=${parentId}`);
      const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
      await composer.waitFor({ state: 'visible', timeout: 30000 });
      await composer.fill(DIALOGUE_TEXT.prompt);
      await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
      await modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'dialogue-pending-question', { timeoutMs: 30000 });
      const pending = await readDialogueDatabaseOracle(databasePath, parentId);
      evidence.barriers.push({ barrier: 'pending-question', ...pending });
      await save();
      mark('dialogue-durable-pending-before-parent-answer');
      modelFixture.releaseBarrier('dialogue-pending-question');
      await modelFixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'dialogue-answered-worker-resume', { timeoutMs: 30000 });
      const answered = await until(() => readDialogueDatabaseOracle(databasePath, parentId, DIALOGUE_TEXT, { state: 'answered' }), signal);
      if (answered.questionId !== pending.questionId || answered.subagentId !== pending.subagentId) throw Error('DIALOGUE_IDENTITY_CHANGED_ON_RESUME');
      evidence.barriers.push({ barrier: 'answered-before-worker-result', ...answered });
      await save();
      mark('dialogue-durable-answer-and-worker-context-resume');
      modelFixture.releaseBarrier('dialogue-answered-worker-resume');
      await page.getByText(DIALOGUE_TEXT.final, { exact: true }).last().waitFor({ state: 'visible', timeout: 30000 });
      evidence.durable = await until(
        () =>
          assertTeamDatabaseOracle(databasePath, parentId, [{ prompt: DIALOGUE_TEXT.task, result: DIALOGUE_TEXT.worker }], DIALOGUE_TEXT, {
            projectId: seeded.projectId,
          }),
        signal,
      );
      await readDialogueDatabaseOracle(databasePath, parentId, DIALOGUE_TEXT, { state: 'answered' });
      modelFixture.assertComplete();
      const accepted = modelFixture.events.filter((event) => event.type === 'accepted');
      if (accepted.length !== 7 || new Set(accepted.map((event) => event.turnId)).size !== 7) throw Error('DIALOGUE_HTTP_SIDE_EFFECT_DUPLICATE');
      evidence.status = 'passed';
      evidence.sideEffects = {
        source: 'durable topology, receipt and dialogue identities',
        teamSpawns: 1,
        workerSpawns: 1,
        questions: 1,
        answeredOutcomes: 1,
        receivedChildReceipts: evidence.durable.completedReceipts,
        httpRequests: 7,
      };
      evidence.coverage = {
        realUi: true,
        realTools: ['execute_tool/spawn_subagent_team', 'execute_tool/spawn_subagent', 'execute_tool/ask_parent', 'execute_tool/submit_result'],
        parentJoin: 'normal spawn tool waits for child result',
        durableQuestion: true,
        durableAnswer: true,
        workerResumed: true,
        minimumProviderCapacity: 1,
        prototypeOverrides: false,
      };
      await save();
      return evidence;
    } catch (error) {
      evidence.status = 'failed';
      evidence.failure = error.message;
      await save();
      throw error;
    }
  };
}
