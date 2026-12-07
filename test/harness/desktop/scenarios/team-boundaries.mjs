import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedTeamQualitySmoke } from '../fixtures/datasets/team-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
import { assertGenerationResourceDiagnostics } from './resource-diagnostics.mjs';

const call = (id, name, args) => ({ toolCall: { index: 0, id, name: 'execute_tool', arguments: JSON.stringify({ name, args }) } });
function containsToolText(value, expected, depth = 0) {
  if (depth > 8 || value == null) return false;
  if (typeof value === 'string') {
    if (value.includes(expected)) return true;
    try {
      return containsToolText(JSON.parse(value), expected, depth + 1);
    } catch {
      return false;
    }
  }
  return typeof value === 'object' && Object.values(value).some((item) => containsToolText(item, expected, depth + 1));
}
export function teamBoundaryToolDiagnostic(request) {
  const messages = request.messages.filter((message) => message.role === 'tool');
  return {
    toolMessages: messages.length,
    items: messages.slice(0, 8).map((message) => {
      const json = JSON.stringify(message.content);
      return {
        bytes: Buffer.byteLength(json),
        sha256: createHash('sha256').update(json).digest('hex'),
        text: json.slice(0, 4096),
        clipped: json.length > 4096,
      };
    }),
  };
}
const toolContains = (expected, onValidationFailure) => (request) => {
  if (!request.messages.some((message) => message.role === 'tool' && containsToolText(message.content, expected))) {
    onValidationFailure?.({ expected, ...teamBoundaryToolDiagnostic(request) });
    throw Error(`TEAM_BOUNDARY_TOOL_RESULT_MISSING:${expected}`);
  }
};
export const UNAVAILABLE_WORKER_WRAPPER = "Model tried to call unavailable tool 'execute_tool'. Available tools: .";
export function assertUnavailableWorkerWrapper(request) {
  const tools = request.tools ?? [];
  if (!Array.isArray(tools) || tools.length !== 0) throw Error('TEAM_BOUNDARY_WRAPPER_WAS_EXPOSED');
  const results = request.messages.filter((message) => message.role === 'tool');
  if (results.length !== 1 || results[0].content !== UNAVAILABLE_WORKER_WRAPPER) throw Error('TEAM_BOUNDARY_UNAVAILABLE_WRAPPER_RESULT');
  return { boundary: 'sdk-unavailable-wrapper', toolDispatches: 0 };
}
export function teamBoundaryScript(variant, { onValidationFailure } = {}) {
  if (!['depth-limit', 'leader-unavailable'].includes(variant)) throw Error('TEAM_BOUNDARY_VARIANT_INVALID');
  const prompt = `BOUNDARY_${variant}_ROOT`,
    final = `BOUNDARY_${variant}_FINAL`;
  const expect = { model: 'fixture-team-model', stream: true };
  const turn = (id, user, chunks, after = [], validation) => ({
    id,
    match: { lastUserMessage: user, ...(after.length ? { after } : {}) },
    expect: {
      ...expect,
      lastUserMessage: user,
      ...(validation
        ? {
            validate:
              typeof validation === 'function'
                ? (request) => {
                    try {
                      return validation(request);
                    } catch (error) {
                      onValidationFailure?.({ expected: UNAVAILABLE_WORKER_WRAPPER, ...teamBoundaryToolDiagnostic(request) });
                      throw error;
                    }
                  }
                : toolContains(validation, onValidationFailure),
          }
        : {}),
    },
    chunks,
  });
  if (variant === 'leader-unavailable')
    return {
      id: variant,
      dispatch: 'matched',
      turns: [
        {
          ...turn('root-delegates', prompt, [
            call('unavailable-leader', 'spawn_subagent_team', {
              leaderName: 'Unavailable fixture leader',
              objective: 'BOUNDARY_UNAVAILABLE_OBJECTIVE',
              suggestedTasks: ['FORBIDDEN_UNAVAILABLE_WORKER'],
              leaderSystemPrompt: 'No fallback allowed.',
            }),
          ]),
          finishReason: 'tool_calls',
        },
        {
          ...turn(
            'leader-unavailable',
            '## Objective\nBOUNDARY_UNAVAILABLE_OBJECTIVE\n\n## Suggested Tasks\n1. FORBIDDEN_UNAVAILABLE_WORKER',
            [],
            ['root-delegates'],
          ),
          error: { status: 401, message: 'BOUNDARY_LEADER_UNAVAILABLE' },
        },
        turn('root-final', prompt, [{ text: final }], ['root-delegates'], 'BOUNDARY_LEADER_UNAVAILABLE'),
      ],
    };
  const spawn = (id, user) => call(id, 'spawn_subagent', { name: id, prompt: user, systemPrompt: 'Follow only the deterministic fixture task.' });
  const leaderPrompt = '## Objective\nBOUNDARY_DEPTH_ONE\n\n## Suggested Tasks\n1. BOUNDARY_DEPTH_TWO';
  return {
    id: variant,
    dispatch: 'matched',
    turns: [
      {
        ...turn('root-spawn', prompt, [
          call('depth-one', 'spawn_subagent_team', {
            leaderName: 'Depth fixture leader',
            objective: 'BOUNDARY_DEPTH_ONE',
            suggestedTasks: ['BOUNDARY_DEPTH_TWO'],
            leaderSystemPrompt: 'Delegate only the deterministic worker task.',
          }),
        ]),
        finishReason: 'tool_calls',
      },
      { ...turn('one-spawn', leaderPrompt, [spawn('depth-two', 'BOUNDARY_DEPTH_TWO')], ['root-spawn']), finishReason: 'tool_calls' },
      {
        ...turn('two-denied-spawn', 'BOUNDARY_DEPTH_TWO', [spawn('forbidden-depth-three', 'FORBIDDEN_DEPTH_THREE')], ['one-spawn']),
        finishReason: 'tool_calls',
      },
      turn('two-final', 'BOUNDARY_DEPTH_TWO', [{ text: 'BOUNDARY_DEPTH_TWO_FINAL' }], ['two-denied-spawn'], assertUnavailableWorkerWrapper),
      turn('one-final', leaderPrompt, [{ text: 'BOUNDARY_DEPTH_ONE_FINAL' }], ['two-final'], 'BOUNDARY_DEPTH_TWO_FINAL'),
      turn('root-final', prompt, [{ text: final }], ['one-final'], 'BOUNDARY_DEPTH_ONE_FINAL'),
    ],
  };
}

export function assertTeamBoundarySnapshot(snapshot, variant) {
  const expectedCount = variant === 'depth-limit' ? 3 : variant === 'leader-unavailable' ? 2 : 0;
  if (!expectedCount || snapshot.conversations.length !== expectedCount) throw Error('TEAM_BOUNDARY_TOPOLOGY');
  if (snapshot.conversations.some((row) => row.projectId !== snapshot.projectId)) throw Error('TEAM_BOUNDARY_FOREIGN_PROJECT');
  const root = snapshot.conversations.find((row) => row.id === snapshot.parentId);
  const children = snapshot.conversations.filter((row) => row.id !== snapshot.parentId);
  if (!root || children.filter((row) => row.parentConversationId === root.id).length !== 1) throw Error('TEAM_BOUNDARY_PARENT');
  if (
    variant === 'depth-limit' &&
    children.filter((row) => row.parentConversationId === children.find((child) => child.parentConversationId === root.id)?.id).length !== 1
  )
    throw Error('TEAM_BOUNDARY_DEPTH');
  const metadata = (row) => (typeof row.providerMetadata === 'string' ? JSON.parse(row.providerMetadata) : (row.providerMetadata ?? {}));
  const users = snapshot.messages.filter((row) => row.role === 'user');
  const principal = users.find((row) => row.conversationId === root.id)?.actorUserId;
  if (!principal || users.length !== expectedCount || new Set(snapshot.messages.map((row) => row.id)).size !== snapshot.messages.length)
    throw Error('TEAM_BOUNDARY_MESSAGE_IDENTITY');
  const cards = snapshot.messages.filter((row) => row.role === 'assistant' && Object.hasOwn(metadata(row), 'subagentDeliveryReceipt'));
  const canonical = snapshot.messages.filter((row) => row.role === 'assistant' && !cards.includes(row));
  if (canonical.length !== expectedCount || cards.length !== children.length) throw Error('TEAM_BOUNDARY_CANONICAL_COUNT');
  for (const conversation of snapshot.conversations) {
    const rows = canonical.filter((row) => row.conversationId === conversation.id),
      traces = snapshot.traces.filter((row) => row.conversationId === conversation.id);
    const expected = conversation.id !== root.id && variant === 'leader-unavailable' ? 'failed' : 'completed';
    const row = rows[0],
      trace = traces[0],
      user = users.find((item) => item.conversationId === conversation.id);
    if (rows.length !== 1 || !row.generationRunId || !row.executionId || !row.modelCallId || row.lifecycleStatus !== expected)
      throw Error(conversation.id === root.id ? 'TEAM_BOUNDARY_ROOT_CANONICAL' : 'TEAM_BOUNDARY_CHILD_CANONICAL');
    if (
      !user ||
      user.actorUserId !== principal ||
      (row.actorUserId != null && row.actorUserId !== principal) ||
      traces.length !== 1 ||
      trace.id !== row.executionId ||
      trace.generationRunId !== row.generationRunId ||
      trace.projectId !== snapshot.projectId ||
      trace.principalId !== principal ||
      trace.status !== expected
    )
      throw Error('TEAM_BOUNDARY_CHILD_TRACE');
    const calls = snapshot.calls.filter((call) => call.id === row.modelCallId && call.executionId === row.executionId);
    if (calls.length !== 1 || calls[0].status !== expected) throw Error('TEAM_BOUNDARY_CALL_ANCHOR');
    const expectedText =
      conversation.id === root.id
        ? `BOUNDARY_${variant}_FINAL`
        : variant === 'depth-limit'
          ? conversation.parentConversationId === root.id
            ? 'BOUNDARY_DEPTH_ONE_FINAL'
            : 'BOUNDARY_DEPTH_TWO_FINAL'
          : undefined;
    if (expectedText !== undefined && messageText(row) !== expectedText) throw Error('TEAM_BOUNDARY_ROOT_CANONICAL');
  }
  const rootMessage = canonical.find((row) => row.conversationId === root.id);
  if (
    snapshot.runs.length !== 1 ||
    snapshot.runs[0].id !== rootMessage.generationRunId ||
    snapshot.runs[0].conversationId !== root.id ||
    snapshot.runs[0].status !== 'completed'
  )
    throw Error('TEAM_BOUNDARY_ROOT_TERMINAL');
  for (const child of children) {
    const targetUser = users.find((row) => row.conversationId === child.id),
      targetReceipt = metadata(targetUser).subagentDelivery;
    const matching = cards.filter((row) => metadata(row).subagentDeliveryReceipt?.subagentId === child.id),
      card = matching[0],
      receipt = card && metadata(card).subagentDeliveryReceipt;
    const targetCanonical = canonical.find((row) => row.conversationId === child.id);
    if (
      matching.length !== 1 ||
      !receipt ||
      !targetReceipt ||
      card.conversationId !== child.parentConversationId ||
      card.actorUserId !== principal ||
      card.lifecycleStatus !== 'completed' ||
      card.generationRunId != null ||
      card.executionId != null ||
      card.modelCallId != null ||
      card.contextExcluded !== 1 ||
      card.contextExclusionReason !== 'subagent_delivery_receipt' ||
      messageText(card) !== '' ||
      receipt.sourceMessageId !== card.id ||
      receipt.messageId !== targetUser.id ||
      receipt.receiptId !== targetUser.generationRunId ||
      receipt.conversationId !== child.id ||
      receipt.deliveryStatus !== 'received' ||
      receipt.generationRunId !== targetCanonical.generationRunId ||
      receipt.executionStatus !== targetCanonical.lifecycleStatus ||
      receipt.text !== messageText(targetCanonical)
    )
      throw Error('TEAM_BOUNDARY_RECEIPT_IDENTITY');
    for (const key of [
      'receiptId',
      'messageId',
      'sourceMessageId',
      'generationRunId',
      'subagentId',
      'conversationId',
      'deliveryStatus',
      'executionStatus',
      'text',
      'error',
    ])
      if (receipt[key] !== targetReceipt[key]) throw Error('TEAM_BOUNDARY_RECEIPT_COPY');
    for (const provenance of [receipt.conversationMessage, targetReceipt.conversationMessage])
      if (
        provenance?.sourceConversationId !== child.parentConversationId ||
        provenance?.targetConversationId !== child.id ||
        provenance.message !== messageText(targetUser)
      )
        throw Error('TEAM_BOUNDARY_RECEIPT_PROVENANCE');
  }
  return { status: 'passed', variant, conversations: expectedCount, rootTerminal: 'completed', childTerminals: children.length };
}
async function readSnapshot(databasePath, seeded) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const conversations = db
      .query('SELECT id,parentConversationId,targetId,projectId FROM conversation_entity WHERE projectId=? ORDER BY rowid LIMIT 9')
      .all(seeded.projectId);
    return {
      projectId: seeded.projectId,
      parentId: seeded.conversationId,
      conversations,
      messages: db
        .query(
          'SELECT m.id,m.conversationId,m.role,m.lifecycleStatus,m.generationRunId,m.executionId,m.modelCallId,m.actorUserId,m.contextExcluded,m.contextExclusionReason,length(CAST(m.content AS BLOB)) contentBytes,CASE WHEN length(CAST(m.content AS BLOB))<=16384 THEN m.content END content,length(CAST(m.providerMetadata AS BLOB)) metadataBytes,CASE WHEN length(CAST(m.providerMetadata AS BLOB))<=16384 THEN m.providerMetadata END providerMetadata FROM message_entity m JOIN conversation_entity c ON c.id=m.conversationId WHERE c.projectId=? ORDER BY m.rowid LIMIT 64',
        )
        .all(seeded.projectId),
      traces: db
        .query(
          'SELECT t.id,t.conversationId,t.status,t.generationRunId,t.projectId,t.principalId FROM execution_trace_entity t JOIN conversation_entity c ON c.id=t.conversationId WHERE c.projectId=? ORDER BY t.rowid LIMIT 16',
        )
        .all(seeded.projectId),
      calls: db
        .query(
          'SELECT call.id,call.executionId,call.status FROM execution_model_call_entity call JOIN execution_trace_entity t ON t.id=call.executionId JOIN conversation_entity c ON c.id=t.conversationId WHERE c.projectId=? LIMIT 32',
        )
        .all(seeded.projectId),
      runs: db
        .query(
          'SELECT id,conversationId,status,errorCode,CASE WHEN length(CAST(error AS BLOB))<=1024 THEN error END error FROM conversation_generation_run_entity WHERE conversationId=? LIMIT 4',
        )
        .all(seeded.conversationId),
    };
  } finally {
    db.close();
  }
}
/** Real UI/public API, tools, SDK and file-SQLite. No runtime replacement/seam. */
export async function verifyTeamBoundaries(context, registerFixture) {
  const { page, client, environment, signal } = context,
    cases = [];
  for (const variant of ['depth-limit', 'leader-unavailable']) {
    let validationFailure;
    const fixture = await startModelFixture({
      scenario: teamBoundaryScript(variant, {
        onValidationFailure: (value) => {
          validationFailure = value;
        },
      }),
    });
    registerFixture(fixture);
    const workspace = path.join(environment.paths.workspaces, variant);
    await mkdir(workspace, { recursive: true });
    const seeded = await seedTeamQualitySmoke({ client, workspace, modelFixture: fixture });
    await submitThroughUi(page, seeded.projectId, seeded.conversationId, `BOUNDARY_${variant}_ROOT`);
    let result;
    try {
      result = await until(async () => assertTeamBoundarySnapshot(await readSnapshot(environment.env.LILKA_DATABASE_PATH, seeded), variant), signal, 30000);
    } catch (error) {
      await writeFile(
        path.join(environment.paths.artifacts, 'team-boundaries-failure.json'),
        JSON.stringify(
          {
            variant,
            limits: { conversations: 9, messages: 64, bodyBytes: 16384, traces: 16, calls: 32, runs: 4 },
            snapshot: await readSnapshot(environment.env.LILKA_DATABASE_PATH, seeded),
            validationFailure: validationFailure ?? null,
          },
          null,
          2,
        ),
      );
      throw error;
    }
    await page.getByText(`BOUNDARY_${variant}_FINAL`, { exact: true }).last().waitFor({ state: 'visible' });
    fixture.assertComplete();
    const accepted = fixture.events.filter((event) => event.type === 'accepted').map((event) => event.turnId);
    if (JSON.stringify(accepted) !== JSON.stringify(teamBoundaryScript(variant).turns.map((turn) => turn.id))) throw Error('TEAM_BOUNDARY_DISPATCH_ORDER');
    cases.push({
      ...result,
      requests: accepted.length,
      ...(variant === 'depth-limit'
        ? { depthBoundary: 'sdk-unavailable-wrapper (empty worker tool surface); exact maxDepth isolation is a separate component contract' }
        : {}),
    });
  }
  const report = {
    status: 'passed',
    scenario: 'team-boundaries',
    cases,
    resources: assertGenerationResourceDiagnostics(await client.messageRouter.queryGenerationResourceDiagnostics.query()),
  };
  await writeFile(path.join(environment.paths.artifacts, 'team-boundaries.json'), JSON.stringify(report, null, 2));
  return report;
}
