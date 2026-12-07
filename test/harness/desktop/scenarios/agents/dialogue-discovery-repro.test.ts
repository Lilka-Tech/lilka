import { expect, test } from 'bun:test';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { startModelFixture } from '../../fixtures/model-http/index';
import { DIALOGUE_TEXT, dialogueTeamModelScenario } from '../dialogue-team-quality-smoke.mjs';

const logger = { info() {}, debug() {}, warn() {}, error() {} };
test('actual discovery ask_parent waits for parent and never dispatches an empty team', async () => {
  const coordinator = new SubagentDialogueCoordinator();
  const adapter = new SubagentExecutorAdapter(logger as any, {} as any, {} as any, {} as any, coordinator);
  const teams: any[] = [];
  (adapter as any).executeTeamStream = async function* (params: any) {
    teams.push(params);
    return { text: 'unexpected empty team' };
  };
  const discovery = (adapter as any).buildSubagentDiscovery({ id: 'parent' }, {}, {}, 1, undefined, undefined, new AbortController().signal, {
    conversationId: 'worker',
    generationRunId: 'worker-run',
    parentDialogueRunId: 'leader-run',
  });
  const tools = new ToolDiscoveryService(logger as any, {} as any, {} as any, {} as any);
  const resultPromise = tools.execute('ask_parent', { question: DIALOGUE_TEXT.question, context: DIALOGUE_TEXT.context }, ['ask_parent'], undefined, [], {
    subagentDiscovery: discovery,
  } as any);
  const question = await coordinator.waitForNext('leader-run' as any, AbortSignal.timeout(1000));
  expect(question?.question).toBe(DIALOGUE_TEXT.question);
  coordinator.submitAnswer(question!.questionId, DIALOGUE_TEXT.answer);
  const result = await resultPromise;
  expect(result).toEqual({
    text: DIALOGUE_TEXT.answer,
    dialogue: { questionId: question!.questionId, runId: 'leader-run', subagentId: 'worker', status: 'answered' },
  });
  expect(teams).toHaveLength(0);
});
test('strict unexpected fixture diagnostics retain bounded synthetic request identity without accepting it', async () => {
  const fixture = await startModelFixture({ scenario: dialogueTeamModelScenario(() => null) });
  try {
    const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fixture-team-model', stream: true, messages: [{ role: 'user', content: '## Objective\n\n\n## Suggested Tasks\n' }] }),
    });
    expect(response.status).toBe(409);
    const event = fixture.events.find((event) => event.type === 'unexpected');
    expect(event?.requestDiagnostic?.lastUserMessage).toBe('## Objective\n\n\n## Suggested Tasks\n');
    expect(event?.requestDiagnostic?.roles).toEqual(['user']);
    expect(event?.requestDiagnostic?.lastUserSha256).toHaveLength(64);
    expect(() => fixture.assertComplete()).toThrow();
  } finally {
    await fixture.close();
  }
});

test('discovery rejects unknown operations and duplicate submissions without delegating a team', async () => {
  const adapter = new SubagentExecutorAdapter(logger as any, {} as any, {} as any, {} as any);
  let teams = 0;
  (adapter as any).executeTeamStream = async function* () {
    teams++;
    return { text: 'wrong' };
  };
  const discovery = (adapter as any).buildSubagentDiscovery({ id: 'parent' }, {}, {}, 1, undefined, undefined, new AbortController().signal, {
    conversationId: 'child',
    generationRunId: 'child-run',
  });
  await expect(discovery.executeSubagent('not_supported', {})).rejects.toThrow('SUBAGENT_DISCOVERY_TOOL_UNSUPPORTED');
  expect(await discovery.executeSubagent('submit_result', { result: 'DONE' })).toEqual({ accepted: true, result: 'DONE' });
  await expect(discovery.executeSubagent('submit_result', { result: 'OTHER' })).rejects.toThrow('SUBAGENT_RESULT_ALREADY_SUBMITTED');
  expect(teams).toBe(0);
});
