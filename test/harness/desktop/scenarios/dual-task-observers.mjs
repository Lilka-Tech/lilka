import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedWorkflowQuality } from '../fixtures/datasets/workflow-router-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { until } from './local-campaign-utils.mjs';
import { createWorkflowTaskThroughUi, readUniqueWorkflowTask } from './workflow-branches.mjs';
import { assertWorkflowDatabaseOracle, WORKFLOW_TEXT, workflowQualityModelScenario, workflowTerminalUiMatches } from './workflow-router-quality.mjs';

const PATHS = ['taskRouter.subscribeAgencyTaskExecutionEvents', 'taskRouter.subscribeTaskExecutionEvents', 'messageRouter.subscribeTaskMessageStream'];
/** Public CDP network events only; no application module imports or JS state. */
export function createSubscriptionWireLedger() {
  const active = new Map(),
    events = [];
  let failure;
  return {
    receive(requestId, payload) {
      if (payload === 'PING' || payload === 'PONG') return;
      let packets;
      try {
        packets = JSON.parse(payload);
      } catch {
        return;
      }
      for (const packet of Array.isArray(packets) ? packets : [packets]) {
        const key = `${requestId}:${packet.id}`;
        if (packet.method === 'subscription' && PATHS.includes(packet.params?.path)) {
          if (active.has(key) || events.length >= 4096) {
            failure = Error('DUAL_WIRE_DUPLICATE_OR_EVENT_CAP');
            return;
          }
          const input = packet.params.input?.json ?? packet.params.input;
          active.set(key, { path: packet.params.path, input });
          events.push({ type: 'start', key, ...active.get(key) });
        } else if (packet.method === 'subscription.stop' && active.has(key)) {
          events.push({ type: 'stop', key, ...active.get(key) });
          active.delete(key);
        }
      }
    },
    count(path, owner) {
      if (failure) throw failure;
      return [...active.values()].filter((row) => row.path === path && (row.input?.taskId === owner || row.input?.agencyId === owner)).length;
    },
    events,
  };
}
export async function verifyDualTaskObservers(context, registerFixture, { rendererCDP }) {
  if (typeof rendererCDP !== 'function') throw Error('DUAL_PANELS_PUBLIC_CDP_REQUIRED');
  const { page, client, environment, signal } = context;
  const cdp = await rendererCDP(),
    wire = createSubscriptionWireLedger();
  const frame = (event) => wire.receive(event.requestId, event.response.payloadData);
  await cdp.send('Network.enable');
  cdp.on('Network.webSocketFrameSent', frame);
  const scenario = workflowQualityModelScenario(),
    fixture = await startModelFixture({ scenario });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'dual-real-panels');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedWorkflowQuality({ client, workspace, modelFixture: fixture }),
    bound = workflowQualityModelScenario(seeded);
  for (let index = 0; index < 2; index++) scenario.turns[index].chunks = bound.turns[index].chunks;
  const report = {
    status: 'running',
    scenario: 'dual-task-observers',
    acceptanceScope: 'actual Work agency monitor and task details, shared agency cache, exact network lifecycle',
    sameTaskPackaged: 'unsupported-by-product-contract',
    sameTaskHookDedupe: 'covered-separately-by-actual-hook-fixture',
    noCrossRendererClaim: true,
  };
  try {
    await createWorkflowTaskThroughUi(page, seeded, WORKFLOW_TEXT.input);
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === 'first-step');
    const task = await until(() => readUniqueWorkflowTask(environment.env.LILKA_DATABASE_PATH, seeded.agencyId, WORKFLOW_TEXT.input), signal);
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?view=agencies&agency=${seeded.agencyId}&task=${task.id}`);
    const panel = page.getByRole('region', { name: /^(Agency task execution|Execução das tarefas da Agência)$/i });
    await until(async () => {
      if ((await panel.count()) !== 1 || !(await panel.isVisible())) throw Error('WORKSHELL_DUPLICATE_OR_MISSING_TASK_PANEL');
      if (wire.count(PATHS[0], seeded.agencyId) !== 1 || wire.count(PATHS[1], task.id) !== 1 || wire.count(PATHS[2], task.id) !== 1)
        throw Error('DUAL_REAL_NETWORK_NOT_READY');
      return true;
    }, signal);
    report.activeCounts = { agency: 1, taskEvents: 1, taskMessages: 1, visibleTaskPanels: 1 };
    await page.getByRole('button', { name: /^(Close task history|Fechar o histórico de tarefas)$/i }).click();
    await until(async () => {
      if (
        (await panel.count()) !== 0 ||
        wire.count(PATHS[1], task.id) !== 0 ||
        wire.count(PATHS[2], task.id) !== 0 ||
        wire.count(PATHS[0], seeded.agencyId) !== 1
      )
        throw Error('TASK_CLOSE_DISRUPTED_AGENCY_OR_RETAINED_TASK_OBSERVER');
      return true;
    }, signal);
    await page.evaluate(() => {
      location.hash = '#/projects';
    });
    await until(() => {
      if (PATHS.some((path) => wire.count(path, path === PATHS[0] ? seeded.agencyId : task.id) !== 0)) throw Error('DUAL_PANELS_NETWORK_NOT_CLEANED');
      return true;
    }, signal);
    fixture.releaseBarrier('workflow-first-held');
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === 'second-step');
    fixture.releaseBarrier('workflow-second-held');
    const durable = await until(() => assertWorkflowDatabaseOracle(environment.env.LILKA_DATABASE_PATH, seeded), signal);
    fixture.assertComplete();
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?view=agencies&agency=${seeded.agencyId}&task=${task.id}`);
    await page.waitForFunction(workflowTerminalUiMatches, { expected: `[concluído] ${WORKFLOW_TEXT.final}`, taskId: task.id }, { timeout: 30000 });
    await page.evaluate(() => {
      location.hash = '#/projects';
    });
    await until(() => {
      if (PATHS.some((path) => wire.count(path, path === PATHS[0] ? seeded.agencyId : task.id) !== 0)) throw Error('DUAL_REOPEN_NETWORK_NOT_CLEANED');
      return true;
    }, signal);
    report.status = 'passed';
    report.durable = durable;
    report.wireEvents = wire.events;
    await writeFile(path.join(environment.paths.artifacts, 'dual-task-observers.json'), JSON.stringify(report, null, 2));
    return report;
  } finally {
    cdp.off('Network.webSocketFrameSent', frame);
    await cdp.detach();
  }
}
