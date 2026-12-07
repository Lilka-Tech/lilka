import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { ownedFixtureDirectory, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
export const MIXED_TEXT = {
  prompt: 'MIXED_LONG_PARENT',
  negative: 'MIXED_ACP_TARGET_REJECT',
  objective: 'MIXED_HTTP_LEADER_OBJECTIVE',
  leader: 'MIXED_HTTP_LEADER_FINAL',
  parent: 'MIXED_ACP_PARENT_FINAL',
  tasks: ['MIXED_HTTP_WORKER_0', 'MIXED_HTTP_WORKER_1'],
};
export const mixedWorkerText = (index) => `MIXED_RESULT_${index}_START\n` + 'π🙂漢字'.repeat(16000) + `\nMIXED_RESULT_${index}_END`;
const call = (index, id, name, args) => ({ toolCall: { index, id, name, arguments: JSON.stringify(args) } });
export function mixedHttpScenario() {
  const common = { model: 'fixture-model', stream: true };
  return {
    id: 'mixed-acp-parent-http-native-team',
    dispatch: 'matched',
    maxRequestBytes: 8 * 1024 * 1024,
    turns: [
      {
        id: 'leader-delegates',
        match: { lastUserMessage: MIXED_TEXT.objective },
        expect: {
          ...common,
          lastUserMessage: MIXED_TEXT.objective,
          validate(request) {
            for (const name of ['spawn_subagent', 'submit_result'])
              if (!request.tools?.some((tool) => tool.function?.name === name)) throw Error(`MIXED_REAL_LEADER_TOOL_MISSING:${name}`);
          },
        },
        chunks: [call(0, 'mixed-worker-0', 'spawn_subagent', { taskIndex: 0 }), call(1, 'mixed-worker-1', 'spawn_subagent', { taskIndex: 1 })],
        finishReason: 'tool_calls',
      },
      ...MIXED_TEXT.tasks.map((prompt, index) => ({
        id: `worker-${index}`,
        match: { lastUserMessage: prompt, after: ['leader-delegates'] },
        expect: { ...common, lastUserMessage: prompt },
        chunks: [
          { barrier: `mixed-worker-${index}-held` },
          ...Array.from({ length: Math.ceil(mixedWorkerText(index).length / 8192) }, (_, part) => ({
            text: mixedWorkerText(index).slice(part * 8192, (part + 1) * 8192),
          })),
        ],
      })),
      {
        id: 'leader-submits',
        match: { lastUserMessage: MIXED_TEXT.objective, after: ['worker-0', 'worker-1'] },
        expect: {
          ...common,
          validate(request) {
            const toolMessages = request.messages.filter((message) => message.role === 'tool');
            for (let index = 0; index < 2; index++) {
              const text = JSON.stringify(toolMessages);
              if (!text.includes(`MIXED_RESULT_${index}_START`) || !text.includes(`MIXED_RESULT_${index}_END`)) throw Error('MIXED_LEADER_RESULT_OMITTED');
            }
          },
        },
        chunks: [call(0, 'mixed-submit', 'submit_result', { result: MIXED_TEXT.leader })],
        finishReason: 'tool_calls',
      },
    ],
  };
}
export function mixedAcpScenario(positive, negative) {
  const schemaAssertion = {
    includedTargetIds: [positive.leaderTargetAgentId, ...positive.tasks.map((task) => task.targetAgentId)],
    excludedTargetIds: negative.tasks.map((task) => task.targetAgentId),
    validArguments: positive,
  };
  return {
    version: 1,
    id: 'mixed-native-long-details',
    turnSelection: 'prompt-matched',
    watchdogMs: 60000,
    turns: [
      {
        expectedUserMessage: MIXED_TEXT.negative,
        steps: [
          {
            type: 'mcp-call',
            serverName: 'lilka-workspace',
            name: 'spawn_subagent_team',
            args: negative,
            schemaAssertion: { ...schemaAssertion, expectedValid: false },
            expectedError: { code: -32000, message: 'Invalid tool arguments' },
          },
          { type: 'text', text: 'MIXED_INVALID_TARGET_REJECTED' },
        ],
      },
      {
        expectedUserMessage: MIXED_TEXT.prompt,
        steps: [
          {
            type: 'mcp-call',
            serverName: 'lilka-workspace',
            name: 'spawn_subagent_team',
            args: positive,
            schemaAssertion: { ...schemaAssertion, expectedValid: true },
            expectedJson: { success: true, invocationId: positive.invocationId },
          },
          { type: 'text', text: MIXED_TEXT.parent },
        ],
      },
    ],
  };
}
async function readMixed(databasePath, parentId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const conversations = db
      .query(
        'SELECT id,parentConversationId,targetId,projectId FROM conversation_entity WHERE id=? OR parentConversationId=? OR parentConversationId IN (SELECT id FROM conversation_entity WHERE parentConversationId=?) ORDER BY rowid',
      )
      .all(parentId, parentId, parentId);
    if (conversations.length > 4) throw Error('MIXED_FOREIGN_OR_EXTRA_CHILD');
    const ids = conversations.map((row) => row.id);
    return {
      conversations,
      messages: db
        .query(
          'SELECT id,conversationId,role,content,generationRunId,providerMetadata,lifecycleStatus FROM message_entity WHERE conversationId IN (SELECT value FROM json_each(?)) ORDER BY rowid',
        )
        .all(JSON.stringify(ids)),
    };
  } finally {
    db.close();
  }
}
export function assertMixedCanonical(snapshot, { parentId, projectId, leaderId, workerIds }) {
  const leader = snapshot.conversations.find((row) => row.parentConversationId === parentId);
  if (snapshot.conversations.length !== 4 || leader?.targetId !== leaderId || snapshot.conversations.some((row) => row.projectId !== projectId))
    throw Error('MIXED_OWNER_TOPOLOGY');
  const result = [];
  for (let index = 0; index < 2; index++) {
    const child = snapshot.conversations.find((row) => row.parentConversationId === leader.id && row.targetId === workerIds[index]);
    if (!child) throw Error('MIXED_WORKER_TARGET');
    const assistant = snapshot.messages.filter((row) => row.conversationId === child.id && row.role === 'assistant');
    if (assistant.length !== 1 || assistant[0].lifecycleStatus !== 'completed' || sha(messageText(assistant[0])) !== sha(mixedWorkerText(index)))
      throw Error('MIXED_FULL_CANONICAL_RESULT');
    const user = snapshot.messages.find((row) => row.conversationId === child.id && row.role === 'user'),
      receipt = JSON.parse(user?.providerMetadata ?? '{}').subagentDelivery;
    if (receipt?.executionStatus !== 'completed' || receipt.subagentId !== child.id || receipt.generationRunId !== assistant[0].generationRunId)
      throw Error('MIXED_WORKER_RECEIPT');
    result.push({
      conversationId: child.id,
      messageId: assistant[0].id,
      sha256: sha(messageText(assistant[0])),
      utf8Bytes: Buffer.byteLength(messageText(assistant[0])),
    });
  }
  return { leaderConversationId: leader.id, workers: result };
}
export async function awaitMixedDetailDetached(root, signal, timeoutMs = 5000) {
  return until(
    async () => {
      if ((await root.getAttribute('open', { timeout: Math.min(500, timeoutMs) })) !== null || (await root.locator('pre').count()) !== 0)
        throw Error('MIXED_DETAILS_RETAINED_AFTER_CLOSE');
      return { closedReleased: true, releaseScope: 'DOM-unmount', physicalGcAsserted: false };
    },
    signal,
    timeoutMs,
  );
}
async function revealRange(page, worker, index, signal) {
  await page.locator(`[data-durable-message-detail="${worker.messageId}"]`).locator('summary').click();
  const root = page.locator(`[data-durable-message-detail="${worker.messageId}"]`);
  await root.locator('[data-durable-reveal]').click();
  await root.getByRole('combobox').selectOption('output');
  const expected = [...mixedWorkerText(index)];
  let offset = 0,
    pages = 0;
  while (offset < expected.length) {
    const text = await until(async () => {
      const statuses = await root.getByRole('status').allTextContents();
      if (!statuses.includes(`${offset} / ${expected.length}`)) throw Error('MIXED_DETAILS_OFFSET_NOT_LOADED');
      const text = await root.locator('pre').innerText();
      if (!text || text !== expected.slice(offset, offset + [...text].length).join('')) throw Error('MIXED_DETAILS_RANGE_NOT_EXACT');
      return text;
    }, signal);
    if (Buffer.byteLength(text) > 16384) throw Error('MIXED_DETAILS_PAGE_CAP');
    offset += [...text].length;
    pages++;
    if (offset < expected.length) await root.locator('[data-durable-range-next]').click();
  }
  await root.locator('summary').click();
  const release = await awaitMixedDetailDetached(root, signal);
  return { pages, bytes: worker.utf8Bytes, explicitOriginal: true, ...release };
}
export async function verifyLongMixedDetails(context, registerFixture) {
  const { environment, client, page, signal } = context;
  const directory = ownedFixtureDirectory(environment, 'mixed-native'),
    workspace = path.join(environment.paths.workspaces, 'mixed-native');
  await mkdir(directory, { recursive: true });
  await mkdir(path.join(directory, 'seed'), { recursive: true });
  await mkdir(path.join(directory, 'active'), { recursive: true });
  await mkdir(workspace, { recursive: true });
  const externalOwnership = { environment, isolation: context.isolation };
  const placeholder = await createAcpFixtureEndpoint({
    directory: path.join(directory, 'seed'),
    ownershipMode: 'external-supervisor',
    externalOwnership,
    scenario: {
      version: 1,
      id: 'mixed-seed-never-dispatched',
      watchdogMs: 5000,
      turns: [{ expectedUserMessage: 'FORBIDDEN_SEED_DISPATCH', steps: [{ type: 'text', text: 'FORBIDDEN' }] }],
    },
  });
  registerFixture(placeholder);
  const http = await startModelFixture({ scenario: mixedHttpScenario() });
  registerFixture(http);
  const seeded = await seedAcpLocal({ client, workspace, fixture: placeholder, label: 'Mixed ACP parent', modelFixture: http, modelContextWindow: 262144 });
  const makeAgent = async (name) =>
    (
      await client.agentRouter.createAgent.mutate({
        name,
        type: 'internal',
        scopeType: 'project',
        scopeProjectId: seeded.projectId,
        modelId: seeded.modelId,
        executionSequence: [{ type: 'model', id: seeded.modelId }],
        systemPrompt: 'Use only the deterministic declared fixture tasks.',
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
  const leaderId = await makeAgent('Mixed HTTP leader'),
    workerIds = [await makeAgent('Mixed HTTP worker zero'), await makeAgent('Mixed HTTP worker one')];
  const advisor = (id) => ({ kind: 'advisor', advisorAgentId: id });
  await client.agentRouter.updateAgent.mutate({ id: seeded.agentId, toolCallPermissions: [leaderId, ...workerIds].map(advisor) });
  await client.agentRouter.updateAgent.mutate({ id: leaderId, toolCallPermissions: workerIds.map(advisor) });
  // Separate project-local ACP target is invalid as a native team worker by the
  // existing model-only contract; no product engine support is invented here.
  const acpTarget = (
    await client.agentRouter.createAgent.mutate({
      name: 'Forbidden ACP team target',
      type: 'internal',
      scopeType: 'project',
      scopeProjectId: seeded.projectId,
      executionSequence: [{ type: 'acp', id: seeded.providerId }],
      acpProviderId: seeded.providerId,
      toolCallPermissions: [],
      knowledgeLabIds: [],
    })
  ).id;
  await client.agentRouter.updateAgent.mutate({ id: seeded.agentId, toolCallPermissions: [leaderId, ...workerIds, acpTarget].map(advisor) });
  await client.agentRouter.updateAgent.mutate({ id: leaderId, toolCallPermissions: [...workerIds, acpTarget].map(advisor) });
  const positive = {
      invocationId: randomUUID(),
      leaderTargetAgentId: leaderId,
      objective: MIXED_TEXT.objective,
      tasks: workerIds.map((targetAgentId, index) => ({ targetAgentId, prompt: MIXED_TEXT.tasks[index] })),
    },
    negative = { ...positive, invocationId: randomUUID(), tasks: [{ targetAgentId: acpTarget, prompt: 'FORBIDDEN_ACP_TEAM_WORKER' }] };
  const fixture = await createAcpFixtureEndpoint({
    directory: path.join(directory, 'active'),
    ownershipMode: 'external-supervisor',
    externalOwnership,
    scenario: mixedAcpScenario(positive, negative),
  });
  registerFixture(fixture);
  await client.acpRouter.updateAcpProvider.mutate({ id: seeded.providerId, command: fixture.command, args: fixture.args, envData: {} });
  await placeholder.stop();
  const negativeConversationId = await seeded.conversation('invalid-target');
  await submitThroughUi(page, seeded.projectId, negativeConversationId, MIXED_TEXT.negative);
  await fixture.waitForEvent((event) => event.type === 'mcp-call-error' && event.matched);
  await page.getByText('MIXED_INVALID_TARGET_REJECTED', { exact: true }).last().waitFor({ state: 'visible' });
  if (
    http.events.some((event) => event.type === 'accepted') ||
    (await readMixed(environment.env.LILKA_DATABASE_PATH, negativeConversationId)).conversations.length !== 1
  )
    throw Error('MIXED_FORBIDDEN_ACP_TARGET_DISPATCHED');
  await submitThroughUi(page, seeded.projectId, seeded.conversationId, MIXED_TEXT.prompt);
  for (let index = 0; index < 2; index++) {
    await http.waitForEvent((event) => event.type === 'barrier' && event.detail === `mixed-worker-${index}-held`);
    http.releaseBarrier(`mixed-worker-${index}-held`);
  }
  const canonical = await until(
    async () =>
      assertMixedCanonical(await readMixed(environment.env.LILKA_DATABASE_PATH, seeded.conversationId), {
        parentId: seeded.conversationId,
        projectId: seeded.projectId,
        leaderId,
        workerIds,
      }),
    signal,
  );
  await fixture.waitForEvent((event) => event.type === 'mcp-call-result' && event.matched);
  await page.getByText(MIXED_TEXT.parent, { exact: true }).last().waitFor({ state: 'visible' });
  http.assertComplete();
  fixture.assertScriptComplete();
  if (
    http.events.filter((event) => event.type === 'accepted').length !== 4 ||
    fixture.events.filter((event) => event.type === 'mcp-call-result').length !== 1 ||
    fixture.events.filter((event) => event.type === 'mcp-call-error').length !== 1 ||
    fixture.events.filter((event) => event.type === 'mcp-call-closed').length !== 2 ||
    fixture.events.filter((event) => event.type === 'mcp-schema-validated').length !== 2
  )
    throw Error('MIXED_STRICT_DISPATCH_OR_MCP_CLEANUP');
  const details = [];
  for (let index = 0; index < 2; index++) {
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?conversation=${canonical.workers[index].conversationId}`);
    await page.locator(`[data-durable-message-detail="${canonical.workers[index].messageId}"]`).waitFor({ state: 'visible' });
    details.push(await revealRange(page, canonical.workers[index], index, signal));
  }
  const report = {
    status: 'passed',
    scenario: 'long-mixed-details',
    engineContract: 'ACP-parent/MCP/HTTP-leader/HTTP-workers',
    negativeAcpTargetZeroDispatch: true,
    negativeAcpTargetBoundary: 'advertised-schema-enum-exclusion',
    schemaAssertions: fixture.events.filter((event) => event.type === 'mcp-schema-validated'),
    canonical,
    details,
    httpRequests: http.events.filter((event) => event.type === 'accepted').length,
    acpAcceptedSequence: fixture.acceptedSequence,
  };
  await writeFile(path.join(environment.paths.artifacts, 'long-mixed-details.json'), JSON.stringify(report, null, 2));
  return report;
}
