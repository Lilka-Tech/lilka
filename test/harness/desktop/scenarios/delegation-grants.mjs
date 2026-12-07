import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { ownedFixtureDirectory, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';

const advisor = (advisorAgentId) => ({ kind: 'advisor', advisorAgentId });
const call = (index, id, name, args) => ({ toolCall: { index, id, name, arguments: JSON.stringify(args) } });
export const GRANT_TEXT = {
  objective: 'GRANT_TEAM_OBJECTIVE',
  workers: ['GRANT_WORKER_ZERO', 'GRANT_WORKER_ONE'],
  results: ['GRANT_ZERO_RESULT', 'GRANT_ONE_RESULT'],
  final: 'GRANT_TEAM_FINAL',
};
export function delegationHttpScript() {
  return {
    id: 'real-grants-two-concurrent-workers',
    dispatch: 'matched',
    turns: [
      {
        id: 'leader',
        match: { lastUserMessage: GRANT_TEXT.objective },
        expect: { model: 'fixture-model', stream: true, lastUserMessage: GRANT_TEXT.objective },
        chunks: [call(0, 'grant-worker-zero', 'spawn_subagent', { taskIndex: 0 }), call(1, 'grant-worker-one', 'spawn_subagent', { taskIndex: 1 })],
        finishReason: 'tool_calls',
      },
      ...GRANT_TEXT.workers.map((prompt, index) => ({
        id: `worker-${index}`,
        match: { lastUserMessage: prompt, after: ['leader'] },
        expect: { model: 'fixture-model', stream: true, lastUserMessage: prompt },
        chunks: [{ barrier: `grant-worker-${index}` }, { text: GRANT_TEXT.results[index] }],
      })),
      {
        id: 'synthesis',
        match: { lastUserMessage: GRANT_TEXT.objective, after: ['worker-0', 'worker-1'] },
        expect: {
          model: 'fixture-model',
          stream: true,
          validate(request) {
            const messages = JSON.stringify(request.messages.filter((message) => message.role === 'tool'));
            for (const text of GRANT_TEXT.results) if (!messages.includes(text)) throw Error('GRANT_CONCURRENT_RESULT_LOST');
          },
        },
        chunks: [call(0, 'grant-submit', 'submit_result', { result: GRANT_TEXT.final })],
        finishReason: 'tool_calls',
      },
    ],
  };
}
export function delegationGrantCases(leaderId, workerIds, acpTarget) {
  const args = () => ({
    invocationId: randomUUID(),
    leaderTargetAgentId: leaderId,
    objective: GRANT_TEXT.objective,
    tasks: workerIds.map((targetAgentId, index) => ({ targetAgentId, prompt: GRANT_TEXT.workers[index] })),
  });
  const normal = args(),
    revoked = args(),
    valid = args();
  return [
    {
      prompt: 'ACP_TARGET_DENIED',
      args: { ...normal, tasks: [{ targetAgentId: acpTarget, prompt: 'FORBIDDEN_ACP_WORKER' }] },
      error: 'Invalid tool arguments',
      boundary: 'advertised-schema-enum-exclusion',
      schemaAssertion: { includedTargetIds: [leaderId, ...workerIds], excludedTargetIds: [acpTarget], validArguments: normal, expectedValid: false },
    },
    {
      prompt: 'REVOKE_SAFE_POINT',
      barrier: 'before-revoked-action',
      allowedAfterRevoke: [leaderId, workerIds[0]],
      args: revoked,
      error: 'Invalid tool arguments',
      boundary: 'live-schema-enum-revocation',
      schemaAssertion: {
        includedTargetIds: [leaderId, workerIds[0]],
        excludedTargetIds: [workerIds[1], acpTarget],
        validArguments: { ...revoked, tasks: [revoked.tasks[0]] },
        expectedValid: false,
      },
    },
    {
      prompt: 'VALID_GRANTED_TEAM',
      args: valid,
      schemaAssertion: { includedTargetIds: [leaderId, ...workerIds], excludedTargetIds: [acpTarget], validArguments: valid, expectedValid: true },
    },
  ];
}
export function delegationAcpScript(cases) {
  return {
    version: 1,
    id: 'grant-revoke-safe-point',
    turnSelection: 'prompt-matched',
    watchdogMs: 60000,
    turns: cases.map((item) => ({
      expectedUserMessage: item.prompt,
      steps: [
        ...(item.barrier ? [{ type: 'barrier', name: item.barrier }] : []),
        {
          type: 'mcp-call',
          serverName: 'lilka-workspace',
          name: 'spawn_subagent_team',
          args: item.args,
          ...(item.schemaAssertion ? { schemaAssertion: item.schemaAssertion } : {}),
          ...(item.error
            ? { expectedError: { code: -32000, message: item.error } }
            : { expectedJson: { success: true, invocationId: item.args.invocationId } }),
        },
        { type: 'text', text: `GRANT_ACK_${item.prompt}` },
      ],
    })),
  };
}
export async function readDelegationGrantSnapshot(databasePath, parentId) {
  const { Database } = await import('bun:sqlite'),
    db = new Database(databasePath, { readonly: true });
  try {
    const conversations = db
      .query(
        'SELECT id,parentConversationId,targetId,projectId FROM conversation_entity WHERE id=? OR parentConversationId=? OR parentConversationId IN (SELECT id FROM conversation_entity WHERE parentConversationId=?) ORDER BY rowid',
      )
      .all(parentId, parentId, parentId);
    const workerTable = db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='acp_subagent_team_worker'").get();
    const normalizedWorkers = workerTable
      ? db
          .query(
            'SELECT workerIndex,revision,worker FROM acp_subagent_team_worker WHERE leaderConversationId IN (SELECT id FROM conversation_entity WHERE parentConversationId=?) ORDER BY workerIndex',
          )
          .all(parentId)
          .map((row) => ({ ...row, worker: JSON.parse(row.worker) }))
      : [];
    return {
      conversations,
      normalizedWorkers,
      messages: db
        .query(
          'SELECT id,conversationId,role,content,providerMetadata,lifecycleStatus,generationRunId FROM message_entity WHERE conversationId IN (SELECT value FROM json_each(?)) ORDER BY rowid',
        )
        .all(JSON.stringify(conversations.map((row) => row.id))),
    };
  } finally {
    db.close();
  }
}
export function assertDelegationGrantCanonical(snapshot, { parentId, projectId, leaderId, workerIds }) {
  const parent = snapshot.conversations.find((row) => row.id === parentId),
    leader = snapshot.conversations.find((row) => row.parentConversationId === parentId);
  if (!parent || snapshot.conversations.length !== 4 || leader?.targetId !== leaderId || snapshot.conversations.some((row) => row.projectId !== projectId))
    throw Error('GRANT_OWNER_TOPOLOGY');
  if (
    snapshot.normalizedWorkers?.length !== 2 ||
    snapshot.normalizedWorkers.some(
      (row, index) =>
        row.workerIndex !== index ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1 ||
        row.worker.targetAgentId !== workerIds[index] ||
        row.worker.state !== 'completed' ||
        row.worker.result?.executionStatus !== 'completed' ||
        row.worker.result?.text !== GRANT_TEXT.results[index],
    )
  )
    throw Error('GRANT_NORMALIZED_CONCURRENT_UPDATE_LOST');
  const verified = [];
  for (const [targetId, index] of workerIds.map((id, index) => [id, index])) {
    const child = snapshot.conversations.find((row) => row.parentConversationId === leader.id && row.targetId === targetId);
    if (!child) throw Error('GRANT_WORKER_TARGET');
    const assistants = snapshot.messages.filter((row) => row.conversationId === child.id && row.role === 'assistant');
    if (assistants.length !== 1 || assistants[0].lifecycleStatus !== 'completed' || messageText(assistants[0]) !== GRANT_TEXT.results[index])
      throw Error('GRANT_EXACT_WORKER_RESULT');
    const user = snapshot.messages.find((row) => row.conversationId === child.id && row.role === 'user'),
      receipt = JSON.parse(user?.providerMetadata ?? '{}').subagentDelivery;
    if (
      typeof receipt?.receiptId !== 'string' ||
      !receipt.receiptId ||
      typeof assistants[0].generationRunId !== 'string' ||
      receipt.executionStatus !== 'completed' ||
      receipt.subagentId !== child.id ||
      receipt.generationRunId !== assistants[0].generationRunId
    )
      throw Error('GRANT_RECEIPT_IDENTITY');
    verified.push({ conversationId: child.id, messageId: assistants[0].id, receiptId: receipt.receiptId });
  }
  const final = snapshot.messages.filter(
    (row) => row.conversationId === leader.id && row.role === 'assistant' && !JSON.parse(row.providerMetadata ?? '{}').subagentDeliveryReceipt,
  );
  if (final.length !== 1 || final[0].lifecycleStatus !== 'completed' || messageText(final[0]) !== GRANT_TEXT.final) throw Error('GRANT_LEADER_FINAL');
  return { leaderConversationId: leader.id, workers: verified };
}
async function expectRejected(operation, label, expectedMessage) {
  let rejected = false;
  try {
    await operation();
  } catch (error) {
    if (error?.message !== expectedMessage) throw Error(`GRANT_UNEXPECTED_REJECTION:${label}:${String(error?.message).slice(0, 256)}`);
    rejected = true;
  }
  if (!rejected) throw Error(`GRANT_EXPECTED_REJECTION:${label}`);
}
/** Leader message persistence precedes final delivery/invocation settlement.
 * Wait for the public durable receipt and actual invocation owner together. */
export async function awaitCompletedDelegationReceipts(client, receiptInput, signal, timeoutMs = 20000) {
  return until(
    async () => {
      const page = await client.acpRouter.queryDelegationReceipts.query(receiptInput);
      if (page.items?.length !== 1 || page.nextCursor !== null || page.items[0].state !== 'completed' || page.items[0].active !== false)
        throw Error('GRANT_PUBLIC_RECEIPT_NOT_COMPLETED_OR_SETTLED');
      return page;
    },
    signal,
    timeoutMs,
  );
}
export async function verifyDelegationGrants(context, registerFixture) {
  const { client, page, environment, signal } = context,
    base = ownedFixtureDirectory(environment, 'delegation-grants'),
    workspace = path.join(environment.paths.workspaces, 'delegation-grants');
  for (const folder of [workspace, path.join(base, 'seed'), path.join(base, 'active')]) await mkdir(folder, { recursive: true });
  const externalOwnership = { environment, isolation: context.isolation };
  const placeholder = await createAcpFixtureEndpoint({
    directory: path.join(base, 'seed'),
    ownershipMode: 'external-supervisor',
    externalOwnership,
    scenario: {
      version: 1,
      id: 'grant-seed-no-dispatch',
      watchdogMs: 5000,
      turns: [{ expectedUserMessage: 'FORBIDDEN_SEED_CALL', steps: [{ type: 'text', text: 'FORBIDDEN' }] }],
    },
  });
  registerFixture(placeholder);
  const http = await startModelFixture({ scenario: delegationHttpScript() });
  registerFixture(http);
  const seeded = await seedAcpLocal({ client, workspace, fixture: placeholder, label: 'Delegation grants', modelFixture: http });
  const makeAgent = async (name) =>
    (
      await client.agentRouter.createAgent.mutate({
        name,
        type: 'internal',
        scopeType: 'project',
        scopeProjectId: seeded.projectId,
        modelId: seeded.modelId,
        executionSequence: [{ type: 'model', id: seeded.modelId }],
        toolCallPermissions: [],
        knowledgeLabIds: [],
        injectSkillMarkdown: false,
        injectKnowledgeContext: false,
        injectProjectMemory: false,
        injectUserMemory: false,
        fallbackModelIds: [],
        fallbackAcpProviderIds: [],
      })
    ).id;
  const leaderId = await makeAgent('Grant leader'),
    workerIds = [await makeAgent('Grant zero'), await makeAgent('Grant one')],
    acpTarget = (
      await client.agentRouter.createAgent.mutate({
        name: 'Grant forbidden ACP target',
        type: 'acp',
        scopeType: 'project',
        scopeProjectId: seeded.projectId,
        acpProviderId: seeded.providerId,
        executionSequence: [{ type: 'acp', id: seeded.providerId }],
        toolCallPermissions: [],
        knowledgeLabIds: [],
      })
    ).id;
  const grants = [leaderId, ...workerIds, acpTarget].map(advisor);
  await client.agentRouter.updateAgent.mutate({ id: seeded.agentId, toolCallPermissions: grants });
  await client.agentRouter.updateAgent.mutate({ id: leaderId, toolCallPermissions: workerIds.map(advisor) });
  const cases = delegationGrantCases(leaderId, workerIds, acpTarget);
  const acp = await createAcpFixtureEndpoint({
    directory: path.join(base, 'active'),
    ownershipMode: 'external-supervisor',
    externalOwnership,
    scenario: delegationAcpScript(cases),
  });
  registerFixture(acp);
  await client.acpRouter.updateAcpProvider.mutate({ id: seeded.providerId, command: acp.command, args: acp.args, envData: {} });
  await placeholder.stop();
  const negative = [];
  for (const item of cases.slice(0, 2)) {
    const conversationId = await seeded.conversation(item.prompt);
    await submitThroughUi(page, seeded.projectId, conversationId, item.prompt);
    if (item.barrier) {
      await acp.waitForEvent((event) => event.type === 'barrier' && event.name === item.barrier);
      await client.agentRouter.updateAgent.mutate({ id: seeded.agentId, toolCallPermissions: item.allowedAfterRevoke.map(advisor) });
      await acp.control('release', { name: item.barrier });
    }
    await until(() => {
      const errors = acp.events.filter((event) => event.type === 'mcp-call-error' && event.matched);
      if (errors.length !== negative.length + 1) throw Error('GRANT_EXPECTED_EXACT_MCP_ERROR_COUNT');
      return errors.at(-1);
    }, signal);
    await page.getByText(`GRANT_ACK_${item.prompt}`, { exact: true }).last().waitFor({ state: 'visible' });
    if (
      http.events.some((event) => event.type === 'accepted' || event.type === 'unexpected') ||
      (await readDelegationGrantSnapshot(environment.env.LILKA_DATABASE_PATH, conversationId)).conversations.length !== 1
    )
      throw Error('GRANT_DENIED_ACTION_DISPATCHED');
    const proof = acp.events.filter((event) => event.type === 'mcp-schema-validated');
    if (proof.length !== negative.length + 1 || proof.at(-1).argsValid !== false) throw Error('GRANT_SCHEMA_PROOF_MISSING');
    negative.push({
      prompt: item.prompt,
      code: item.error,
      boundary: item.boundary,
      schemaControlScope: 'schema-only-never-dispatched-permitted-targets',
      allowedAfterRevoke: item.allowedAfterRevoke ?? null,
      childDispatches: 0,
    });
  }
  await client.agentRouter.updateAgent.mutate({ id: seeded.agentId, toolCallPermissions: grants });
  await submitThroughUi(page, seeded.projectId, seeded.conversationId, 'VALID_GRANTED_TEAM');
  for (let index = 0; index < 2; index++) await http.waitForEvent((event) => event.type === 'barrier' && event.detail === `grant-worker-${index}`);
  for (let index = 0; index < 2; index++) http.releaseBarrier(`grant-worker-${index}`);
  const canonical = await until(
    async () =>
      assertDelegationGrantCanonical(await readDelegationGrantSnapshot(environment.env.LILKA_DATABASE_PATH, seeded.conversationId), {
        parentId: seeded.conversationId,
        projectId: seeded.projectId,
        leaderId,
        workerIds,
      }),
    signal,
  );
  await page.getByText('GRANT_ACK_VALID_GRANTED_TEAM', { exact: true }).last().waitFor({ state: 'visible' });
  const receiptInput = { projectId: seeded.projectId, callerId: seeded.agentId },
    settledReceipts = await awaitCompletedDelegationReceipts(client, receiptInput, signal),
    receipt = settledReceipts.items[0];
  await expectRejected(
    () =>
      client.acpRouter.closeUnknownDelegationReceipt.mutate({
        ...receiptInput,
        id: receipt.id,
        expectedCreatedAt: 'stale-version',
        confirmation: 'close-unknown-without-reexecution',
      }),
    'terminal-receipt-mutation',
    'Receipt state changed; refresh before reconciling',
  );
  await expectRejected(
    () => client.acpRouter.queryDelegationReceipts.query({ ...receiptInput, callerId: randomUUID() }),
    'foreign-caller',
    'Delegation receipts require the current project owner',
  );
  const after = await client.acpRouter.queryDelegationReceipts.query(receiptInput);
  if (JSON.stringify(after) !== JSON.stringify(settledReceipts)) throw Error('GRANT_REJECTED_OPERATION_MUTATED_RECEIPT');
  http.assertComplete();
  acp.assertScriptComplete();
  if (
    http.events.filter((event) => event.type === 'accepted').length !== 4 ||
    acp.events.filter((event) => event.type === 'mcp-call-error' && event.matched).length !== 2 ||
    acp.events.filter((event) => event.type === 'mcp-schema-validated').length !== 3 ||
    acp.events.filter((event) => event.type === 'mcp-call-closed').length !== 3
  )
    throw Error('GRANT_EXTRA_DISPATCH');
  const report = {
    status: 'passed',
    scenario: 'delegation-grants',
    negative,
    schemaAssertions: acp.events.filter((event) => event.type === 'mcp-schema-validated'),
    canonical,
    requests: 4,
    concurrentWorkerResults: 2,
    receiptId: receipt.id,
    terminalReceiptMutationRejected: true,
    foreignCallerRejected: true,
  };
  await writeFile(path.join(environment.paths.artifacts, 'delegation-grants.json'), JSON.stringify(report, null, 2));
  return report;
}
