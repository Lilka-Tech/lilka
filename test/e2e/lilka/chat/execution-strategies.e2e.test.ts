import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from './chat-fixture';

const serverUrl = () => readFileSync(resolve('test/e2e/lilka/chat/.server-url'), 'utf8').trim();

async function query<T>(name: string, input?: unknown): Promise<T> {
  const url = input ? `${serverUrl()}/trpc/${name}?input=${encodeURIComponent(JSON.stringify(input))}` : `${serverUrl()}/trpc/${name}`;
  const response = await fetch(url);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}

async function mutate<T>(name: string, input: unknown): Promise<T> {
  const response = await fetch(`${serverUrl()}/trpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return (JSON.parse(body) as { result: { data: T } }).result.data;
}

test.describe('Project runtime behaviors (v0)', () => {
  test('System 1 First escalation is configured from Harness behaviors, not agent cognitivePolicy', async ({ page }) => {
    const [project] = await query<Array<{ id: string }>>('projectRouter.queryProjects');
    const models = await query<Array<{ id: string; name: string }>>('modelRouter.queryModels');
    const decisions = await query<Array<{ id: string; backendKind: string }>>('agentRouter.queryDecisionModels');
    const generative = models[0];
    const decision = decisions.find((item) => item.backendKind === 'fake') ?? decisions[0];
    if (!generative || !decision) throw new Error('Missing seeded engines');

    await mutate('systemBehaviorRouter.updateSystemBehavior', {
      projectId: project.id,
      behaviorKey: 'agent-controller',
      enabled: true,
      prompts: {
        controllerMode: 'closed',
        decisionModelId: decision.id,
        closedEscalationMode: 'generation',
      },
    });
    await mutate('systemBehaviorRouter.updateSystemBehavior', {
      projectId: project.id,
      behaviorKey: 'generation-auxiliary',
      enabled: true,
      prompts: { executorKind: 'model', modelId: generative.id },
    });

    await page.goto(`/projects/${project.id}/harness/settings/behaviors`);
    await expect(page.getByLabel('Decision engine', { exact: true })).toHaveValue(decision.id);
    await expect(page.getByLabel('Open-work escalation', { exact: true })).toHaveValue('generation');

    const agents = await query<Array<{ id: string; cognitivePolicy: null; executionStrategy: string | null }>>('agentRouter.queryAgents');
    const agent = agents.find((item) => item.executionStrategy === 'system_1_first') ?? agents[0];
    expect(agent.cognitivePolicy).toBeNull();
  });
});
