import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { assertRouterRejectsAcpParticipant, seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { boundedErrorDiagnostic } from '../runner/error-diagnostic.mjs';
import { makeAcpLocalScenario } from './acp-local-closure.mjs';
import { answerHumanUi, assertFixtureExited, completed, idle, stopByUi, submit, terminal, until } from './acp-local-ui.mjs';

async function prepare(context, registerFixture, kind, suffix = '') {
  const directory = path.join(context.environment.root, `policy-${kind}${suffix}`);
  await mkdir(directory, { recursive: true });
  const fixture = await createAcpFixtureEndpoint({
    directory,
    scenario: makeAcpLocalScenario(kind),
    ownershipMode: 'external-supervisor',
    externalOwnership: {
      environment: context.environment,
      isolation: context.isolation,
    },
  });
  registerFixture(fixture);
  const workspace = path.join(context.environment.paths.workspaces, `policy-${kind}${suffix}`);
  await mkdir(workspace, { recursive: true });
  const seed = await seedAcpLocal({
    client: context.client,
    workspace,
    fixture,
    label: `ACP ${kind}`,
  });
  return { fixture, seed };
}
export async function verifyAcpPolicyCampaign(context, registerFixture, { modelFixture } = {}) {
  const cases = [];
  const progress = { status: 'running', cases };
  const save = () => writeFile(path.join(context.environment.paths.artifacts, 'acp-policy-progress.json'), JSON.stringify(progress, null, 2));
  const record = async (value) => {
    cases.push(value);
    await save();
  };
  await save();
  try {
    const prepareCase = async (kind, suffix = '') => {
      progress.stage = kind + suffix;
      await save();
      return prepare(context, registerFixture, kind, suffix);
    };
    const retry = await prepareCase('initialize-retry');
    await submit(context, retry.seed, 'LOCAL_RETRY');
    await completed(context, retry.seed, [{ prompt: 'LOCAL_RETRY', expected: 'RETRY_COMPLETE_ONCE' }]);
    retry.fixture.assertLifecycleComplete();
    retry.fixture.assertScriptComplete();
    if (retry.fixture.lifecycleSequence.filter((e) => e.method === 'initialize').length !== 3 || retry.fixture.acceptedSequence.length !== 1)
      throw Error('ACP_RETRY_ATTEMPT_OR_PROMPT_COUNT');
    await record({
      id: 'initialize-transient-retry',
      status: 'passed',
      initializes: 3,
      prompts: 1,
    });
    const auth = await prepareCase('auth-terminal');
    await submit(context, auth.seed, 'UNEXPECTED_AUTH_PROMPT');
    const authRun = await terminal(context, auth.seed);
    if (authRun.status !== 'error' || !String(authRun.error).includes('authentication denied fixture') || auth.fixture.acceptedSequence.length !== 0)
      throw Error('ACP_AUTH_TERMINAL_DISPATCHED');
    auth.fixture.assertLifecycleComplete();
    await idle(context, 1000);
    if (auth.fixture.lifecycleSequence.length !== 2) throw Error('ACP_AUTH_TERMINAL_RETRIED');
    await assertFixtureExited(context, auth.fixture);
    await record({ id: 'auth-terminal', status: 'passed', prompts: 0 });
    const human = await prepareCase('human');
    await submit(context, human.seed, 'LOCAL_HUMAN');
    await human.fixture.waitForEvent((e) => e.type === 'human-request', 30000);
    await answerHumanUi(context);
    await completed(context, human.seed, [{ prompt: 'LOCAL_HUMAN', expected: 'BEFORE_QUESTIONAFTER_QUESTION' }]);
    human.fixture.assertScriptComplete();
    if (human.fixture.events.filter((e) => e.type === 'human-response').length !== 1) throw Error('ACP_HUMAN_RESPONSE_COUNT');
    let staleError;
    const humanEvent = human.fixture.events.find((e) => e.type === 'human-request');
    const humanRun = await terminal(context, human.seed);
    try {
      await context.client.messageRouter.respondAcpUserPrompt.mutate({
        runId: humanRun.id,
        requestId: `${humanRun.id}:string:${encodeURIComponent(humanEvent.rpcId)}`,
        outcome: 'cancelled',
      });
    } catch (error) {
      staleError = error;
    }
    if (!staleError) throw Error('ACP_STALE_HUMAN_RESPONSE_ACCEPTED');
    await record({
      id: 'human-question-actual-ui',
      status: 'passed',
      staleRejected: true,
    });
    const cancelHuman = await prepareCase('human-cancel', '-cancel');
    await submit(context, cancelHuman.seed, 'LOCAL_HUMAN');
    await cancelHuman.fixture.waitForEvent((e) => e.type === 'human-request', 30000);
    const cancelled = await stopByUi(context, cancelHuman.seed);
    if (cancelled.status !== 'cancelled') throw Error('ACP_HUMAN_CANCEL_NOT_TERMINAL');
    const cancelledReply = await cancelHuman.fixture.waitForEvent((e) => e.type === 'human-response', 10000);
    if (!cancelledReply.cancelled || !cancelledReply.matched || !cancelledReply.wireCancellationRequired) throw Error('ACP_HUMAN_CANCEL_NOT_PROPAGATED');
    await cancelHuman.fixture.waitForEvent((e) => e.type === 'human-cancel-wire-matched', 10000);
    await cancelHuman.fixture.waitForEvent((e) => e.type === 'human-session-cancel-observed', 10000);
    await cancelHuman.fixture.waitForEvent((e) => e.type === 'turn-complete' && e.cancelled === true, 10000);
    if (cancelHuman.fixture.events.some((e) => e.type === 'turn-complete' && !e.cancelled)) throw Error('ACP_HUMAN_CANCEL_FOLLOWUP_COMPLETED');
    await assertFixtureExited(context, cancelHuman.fixture);
    await record({ id: 'cancel-pending-human-actual-ui', status: 'passed' });
    const deadline = await prepareCase('setup-deadline');
    await submit(context, deadline.seed, 'UNEXPECTED_DEADLINE_PROMPT');
    await deadline.fixture.waitForEvent((e) => e.type === 'barrier' && e.name === 'hold-initialize', 30000);
    const deadlineRun = await terminal(context, deadline.seed, 85000);
    if (deadlineRun.status !== 'error' || !String(deadlineRun.error).includes('ACP_SETUP_DEADLINE') || deadline.fixture.acceptedSequence.length)
      throw Error('ACP_SETUP_DEADLINE_NOT_SAFE_ERROR');
    await assertFixtureExited(context, deadline.fixture);
    await record({ id: 'setup-deadline', status: 'passed', prompts: 0 });
    const backoff = await prepareCase('cancel-backoff');
    const backoffRun = await submit(context, backoff.seed, 'LOCAL_CANCEL');
    await backoff.fixture.waitForEvent((e) => e.type === 'scripted-lifecycle-error', 30000);
    await context.client.messageRouter.cancelConversationGeneration.mutate({
      runId: backoffRun.id,
    });
    const atFence = backoff.fixture.lifecycleSequence.length;
    await idle(context, 1500);
    if (backoff.fixture.lifecycleSequence.length !== atFence || backoff.fixture.acceptedSequence.length || backoff.fixture.oracleErrors.length)
      throw Error('ACP_CANCEL_POST_FENCE_DISPATCH');
    if ((await terminal(context, backoff.seed)).status !== 'cancelled') throw Error('ACP_CANCEL_NOT_TERMINAL');
    await assertFixtureExited(context, backoff.fixture);
    await record({
      id: 'cancel-after-initialize-error',
      status: 'passed',
      callsAtFence: atFence,
      observationMs: 1500,
      limitation: 'No claim that cancellation won before an already granted retry.',
    });
    modelFixture = await startModelFixture({
      scenario: {
        id: 'local-acp-http-fallback',
        turns: [
          {
            id: 'fallback-only',
            expect: {
              model: 'fixture-model',
              lastUserMessage: 'LOCAL_FALLBACK',
              stream: true,
            },
            chunks: [{ text: 'LOCAL_FALLBACK_COMPLETE' }],
          },
        ],
      },
    });
    registerFixture(modelFixture);
    const fallback = await prepareCase('fallback');
    await mkdir(path.join(context.environment.paths.workspaces, 'fallback-mixed'), { recursive: true });
    const mixed = await seedAcpLocal({
      client: context.client,
      workspace: path.join(context.environment.paths.workspaces, 'fallback-mixed'),
      fixture: fallback.fixture,
      label: 'Local mixed execution sequence',
      modelFixture,
    });
    await submit(context, mixed, 'LOCAL_FALLBACK');
    await completed(context, mixed, [{ prompt: 'LOCAL_FALLBACK', expected: 'LOCAL_FALLBACK_COMPLETE' }]);
    fallback.fixture.assertScriptComplete();
    fallback.fixture.assertLifecycleComplete();
    modelFixture.assertComplete();
    await record({
      id: 'executionSequence-ACP-to-local-model',
      status: 'passed',
      acpPrompts: 1,
    });
    await record(
      await assertRouterRejectsAcpParticipant({
        client: context.client,
        providerId: mixed.providerId,
        modelId: mixed.modelId,
        fixtureEvents: fallback.fixture.events,
      }),
    );
    const fallbackAuth = await prepareCase('auth-terminal', '-fallback');
    const unavailable = await prepareCase('fallback-unavailable');
    await context.client.agentRouter.updateAgent.mutate({
      id: unavailable.seed.agentId,
      executionSequence: [
        { type: 'acp', id: unavailable.seed.providerId },
        { type: 'acp', id: fallbackAuth.seed.providerId },
      ],
    });
    const authCallsBefore = fallbackAuth.fixture.lifecycleSequence.length;
    await submit(context, unavailable.seed, 'LOCAL_FALLBACK_NONE');
    const unavailableRun = await terminal(context, unavailable.seed);
    if (
      unavailableRun.status !== 'error' ||
      unavailable.fixture.acceptedSequence.length !== 1 ||
      fallbackAuth.fixture.acceptedSequence.length !== 0 ||
      fallbackAuth.fixture.lifecycleSequence.length - authCallsBefore !== 2
    )
      throw Error('ACP_FALLBACK_UNAVAILABLE_FENCE');
    await assertFixtureExited(context, unavailable.fixture);
    await assertFixtureExited(context, fallbackAuth.fixture);
    await record({ id: 'fallback-unavailable-terminal', status: 'passed' });
    // Every variant above must provide its own fence and exact request count.
    // They are deliberately not counted passed by the above happy human/retry runs.
    progress.status = 'passed';
    await save();
    return {
      status: 'passed',
      tier: 'actual-packaged-private-normal-api',
      cases,
    };
  } catch (error) {
    progress.status = 'failed';
    progress.failure = boundedErrorDiagnostic(error);
    await save();
    throw error;
  }
}
