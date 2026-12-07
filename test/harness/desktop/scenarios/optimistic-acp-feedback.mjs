import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { seedAcpLocal } from '../fixtures/datasets/acp-local-seed.mjs';
import { makeAcpLocalScenario } from './acp-local-closure.mjs';
import { assertFixtureExited, completed, navigate, stopByUi, terminal, until } from './acp-local-ui.mjs';

const prompt = 'V37_FEEDBACK_FIRST';
const queued = 'V37_FEEDBACK_QUEUED';
const labels = {
  sending: /^(Sending…|Enviando…)$/,
  preparing: /^(Preparing model…|Preparando modelo…|Waiting for model…|Aguardando modelo…)$/,
  generating: /^(Generating response…|Gerando resposta…)$/,
  queued: /^(Queued \(1\)|Na fila \(1\))$/,
};
export function optimisticAcpFeedbackFixture(kind) {
  if (kind === 'error') return makeAcpLocalScenario('auth-terminal');
  return {
    version: 1,
    id: `v37-feedback-${kind}`,
    watchdogMs: 60000,
    turnSelection: 'prompt-matched',
    lifecycle: [{ method: 'initialize', barrier: 'init-held' }, { method: 'session/new' }, { method: 'initialize' }, { method: 'session/new' }],
    turns: ['cancel', 'ack-cancel'].includes(kind)
      ? [{ expectedUserMessage: 'MUST_NOT_DISPATCH', steps: [{ type: 'text', text: 'FORBIDDEN' }] }]
      : [
          {
            expectedUserMessage: prompt,
            steps: [
              { type: 'barrier', name: 'before-content' },
              { type: 'text', text: 'V37_REAL_PROVIDER_TEXT' },
              { type: 'barrier', name: 'provider-active' },
              { type: 'text', text: '_DONE' },
            ],
          },
          { expectedUserMessage: queued, steps: [{ type: 'text', text: 'V37_REAL_QUEUE_RESULT' }] },
        ],
  };
}
export function releaseFeedbackBarrier(fixture, name) {
  if (!['init-held', 'before-content', 'provider-active'].includes(name)) throw Error('V37_UNKNOWN_FEEDBACK_BARRIER');
  fixture.control('release', { name });
}
const status = (page, name) => page.getByRole('status').filter({ hasText: name });
async function visibleStatus(page, name) {
  const match = status(page, name);
  if ((await match.count()) !== 1 || !(await match.isVisible())) throw Error('V37_FACTUAL_STATUS_NOT_VISIBLE');
  return match.innerText();
}
async function assertNoInventedActivity(page) {
  const statuses = await page.getByRole('status').allTextContents();
  if (statuses.some((text) => /Generating response|Gerando resposta|Thinking|Pensando|Running tool|Executando ferramenta/i.test(text)))
    throw Error('V37_UNOBSERVED_PROVIDER_ACTIVITY');
}

export async function verifyOptimisticAcpFeedback(context, registerFixture) {
  const report = { status: 'running', scope: 'real UI submit/queue/cancel plus strict ACP lifecycle; no fabricated provider state', cases: [] };
  const save = () => writeFile(path.join(context.environment.paths.artifacts, 'optimistic-acp-feedback.json'), JSON.stringify(report, null, 2));
  await save();
  try {
    for (const kind of ['success', 'cancel', 'ack-cancel', 'error']) {
      const directory = path.join(context.environment.root, 'fixtures', `optimistic-feedback-${kind}`);
      const workspace = path.join(context.environment.paths.workspaces, `optimistic-feedback-${kind}`);
      await mkdir(directory, { recursive: true });
      await mkdir(workspace, { recursive: true });
      const fixture = await createAcpFixtureEndpoint({
        directory,
        scenario: optimisticAcpFeedbackFixture(kind),
        ownershipMode: 'external-supervisor',
        externalOwnership: { environment: context.environment, isolation: context.isolation },
      });
      registerFixture(fixture);
      const seed = await seedAcpLocal({ client: context.client, workspace, fixture, label: `V37 ${kind}` });
      report.currentCase = { kind, seed: { projectId: seed.projectId, conversationId: seed.conversationId, agentId: seed.agentId }, stage: 'navigation' };
      await save();
      await navigate(context.page, seed);
      // Each case was created by a public API outside the renderer cache. A
      // normal reload and exact selected-agent fence precede every submit.
      await context.page.reload({ waitUntil: 'domcontentloaded' });
      await navigate(context.page, seed);
      await context.page.getByRole('combobox', { name: new RegExp('^(Agent|Agente): V37 ' + kind + '$') }).waitFor({ state: 'visible', timeout: 30000 });
      const metadata = await context.client.conversationRouter.queryConversationById.query({ id: seed.conversationId });
      if (metadata.targetId !== seed.agentId || metadata.projectId !== seed.projectId) throw Error('V38_FEEDBACK_CONVERSATION_OWNER');
      report.currentCase.stage = 'selected-agent-ready';
      await save();
      const composer = context.page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
      if (kind === 'error') {
        await composer.fill('UNEXPECTED_AUTH_PROMPT');
        await context.page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
        const run = await terminal(context, seed);
        if (run.status !== 'error' || !String(run.error).includes('authentication denied fixture') || fixture.acceptedSequence.length !== 0)
          throw Error('V37_AUTH_ERROR_OR_DISPATCH');
        await until(async () => (await context.page.getByRole('button', { name: /^(Stop generation|Interromper a geração)$/i }).count()) === 0, context.signal);
        await context.page
          .getByText(/authentication denied fixture/)
          .first()
          .waitFor({ state: 'visible' });
        fixture.assertLifecycleComplete();
        await assertFixtureExited(context, fixture);
        report.cases.push({ kind, runId: run.id, status: run.status, dispatches: 0 });
        await save();
        continue;
      }
      // Delay the actual public start request without changing its input or response.
      // This isolates optimistic feedback from backend/provider latency.
      let releaseStart, markStart;
      const startHeld = new Promise((resolve) => {
        markStart = resolve;
      });
      const gate = new Promise((resolve) => {
        releaseStart = resolve;
      });
      const pattern = '**/messageRouter.startConversationGeneration*';
      let heldRequests = 0,
        routeFailure;
      const route = async (request) => {
        try {
          const body = request.request().postDataJSON(),
            input = body?.json ?? body;
          if (input?.conversationId !== seed.conversationId || input?.agentId !== seed.agentId || input?.projectId !== seed.projectId) {
            report.currentCase.requestOwner = { conversationId: input?.conversationId, agentId: input?.agentId, projectId: input?.projectId };
            throw Error('V38_FEEDBACK_START_OWNER');
          }
          report.currentCase.requestOwner = { conversationId: input.conversationId, agentId: input.agentId, projectId: input.projectId };
          heldRequests++;
          if (kind === 'ack-cancel') {
            // Execute the real public mutation unchanged, but hold its real ACK
            // from the renderer until Stop has visibly entered pending state.
            const response = await request.fetch();
            try {
              markStart();
              await gate;
              await request.fulfill({ response });
            } finally {
              await response.dispose();
            }
          } else {
            markStart();
            await gate;
            await request.continue();
          }
        } catch (error) {
          routeFailure = error;
          report.currentCase.transportFailure = String(error.message).slice(0, 256);
          markStart();
          await request.abort('failed').catch(() => undefined);
        }
      };
      const transport = [];
      report.currentCase.transport = transport;
      const localRequest = (request) => {
        try {
          const url = new URL(request.url());
          if (!url.pathname.endsWith('/messageRouter.startConversationGeneration')) return null;
          return {
            origin: ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ? url.origin.slice(0, 128) : '[non-loopback]',
            path: url.pathname.slice(0, 128),
            method: request.method().slice(0, 16),
          };
        } catch {
          return null;
        }
      };
      const recordTransport = (record) => {
        if (transport.length < 16) transport.push(record);
        else report.currentCase.transportOmitted = (report.currentCase.transportOmitted ?? 0) + 1;
      };
      const failedRequest = (request) => {
        const identity = localRequest(request);
        if (!identity) return;
        const errorText = String(request.failure()?.errorText ?? 'unknown').slice(0, 256);
        report.currentCase.transportFailure = errorText;
        recordTransport({ ...identity, event: 'requestfailed', errorText });
      };
      const responseObserved = (response) => {
        const identity = localRequest(response.request());
        if (identity) recordTransport({ ...identity, event: 'response', status: response.status() });
      };
      context.page.on('requestfailed', failedRequest);
      context.page.on('response', responseObserved);
      await context.page.route(pattern, route);
      try {
        report.currentCase.stage = 'start-request-hold';
        await save();
        await composer.fill(prompt);
        await context.page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
        let heldTimer;
        try {
          await Promise.race([
            startHeld,
            new Promise((_, reject) => {
              heldTimer = setTimeout(() => reject(Error('V37_START_REQUEST_NOT_HELD')), 10000);
            }),
          ]);
        } finally {
          clearTimeout(heldTimer);
        }
        if (routeFailure) throw routeFailure;
        const sending = await visibleStatus(context.page, labels.sending);
        await assertNoInventedActivity(context.page);
        if (kind === 'ack-cancel') {
          await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'init-held');
          await context.page.getByRole('button', { name: /^(Stop generation|Interromper a geração)$/i }).click();
          const stopping = await until(() => visibleStatus(context.page, /^(Stopping…|Interrompendo…)$/), context.signal);
          if (heldRequests !== 1 || fixture.acceptedSequence.length !== 0) throw Error('V37_CANCEL_ACK_HOLD_DISPATCH');
          releaseStart();
          const run = await terminal(context, seed);
          if (run.status !== 'cancelled') throw Error('V37_LATE_ACK_NOT_CANCELLED');
          await assertFixtureExited(context, fixture);
          if (fixture.acceptedSequence.length !== 0) throw Error('V37_LATE_ACK_PROMPT_DISPATCH');
          report.cases.push({ kind, sending, stopping, realAckWithheld: true, runId: run.id, dispatches: 0 });
          await save();
          continue;
        }
        if (fixture.lifecycleSequence.length !== 0 || fixture.acceptedSequence.length !== 0 || heldRequests !== 1) throw Error('V37_PRE_ACK_DISPATCH');
        report.currentCase.stage = 'initialize-barrier';
        await save();
        releaseStart();
        await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'init-held');
        const preparing = await until(() => visibleStatus(context.page, labels.preparing), context.signal);
        await assertNoInventedActivity(context.page);
        if (fixture.acceptedSequence.length !== 0) throw Error('V37_INIT_HOLD_PROMPT_DISPATCH');
        if (kind === 'cancel') {
          const run = await stopByUi(context, seed);
          if (run.status !== 'cancelled') throw Error('V37_CANCEL_NOT_TERMINAL');
          await assertFixtureExited(context, fixture);
          if (fixture.acceptedSequence.length !== 0) throw Error('V37_CANCEL_DISPATCHED_PROMPT');
          report.cases.push({ kind, sending, preparing, runId: run.id, dispatches: 0 });
        } else {
          releaseFeedbackBarrier(fixture, 'init-held');
          await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'before-content');
          await until(() => visibleStatus(context.page, labels.preparing), context.signal);
          await assertNoInventedActivity(context.page);
          releaseFeedbackBarrier(fixture, 'before-content');
          await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'provider-active');
          const generating = await until(() => visibleStatus(context.page, labels.generating), context.signal);
          await context.page.getByText('V37_REAL_PROVIDER_TEXT', { exact: true }).waitFor({ state: 'visible' });
          await composer.fill(queued);
          await composer.press('Enter');
          const queueLabel = await until(() => visibleStatus(context.page, labels.queued), context.signal);
          if (fixture.acceptedSequence.length !== 1) throw Error('V37_QUEUE_DISPATCHED_WHILE_ACTIVE');
          releaseFeedbackBarrier(fixture, 'provider-active');
          await completed(context, seed, [
            { prompt, expected: 'V37_REAL_PROVIDER_TEXT_DONE' },
            { prompt: queued, expected: 'V37_REAL_QUEUE_RESULT' },
          ]);
          fixture.assertScriptComplete();
          if (fixture.acceptedSequence.length !== 2 || fixture.events.some((event) => event.type === 'unexpected'))
            throw Error('V37_QUEUE_OR_DUPLICATE_DISPATCH');
          await until(async () => (await status(context.page, labels.queued).count()) === 0, context.signal);
          await fixture.stop();
          await assertFixtureExited(context, fixture);
          report.cases.push({ kind, intentionalFixtureTeardownAfterComplete: true, sending, preparing, generating, queueLabel, dispatches: 2 });
        }
        if (routeFailure) throw routeFailure;
        await save();
      } catch (error) {
        report.currentCase.fixture = {
          accepted: fixture.acceptedSequence.length,
          lifecycle: fixture.lifecycleSequence.length,
          events: fixture.events.slice(-16).map((event) => ({ type: event.type, method: event.method, name: event.name, pid: event.pid })),
        };
        report.currentCase.uiStatuses = (await context.page.getByRole('status').allTextContents()).slice(0, 10).map((text) => text.slice(0, 256));
        await save();
        throw error;
      } finally {
        releaseStart();
        context.page.off('requestfailed', failedRequest);
        context.page.off('response', responseObserved);
        await context.page.unroute(pattern, route);
      }
    }
    report.status = 'passed';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = String(error.message).slice(0, 1024);
    await save();
    throw error;
  }
}
