import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openAgentDraft, test } from './chat-fixture';

const baseUrl = () => readFileSync(resolve(__dirname, '.server-url'), 'utf8').trim();
async function query<T>(path: string, input?: unknown): Promise<T> {
  const url = `${baseUrl()}/trpc/${path}${input ? `?input=${encodeURIComponent(JSON.stringify(input))}` : ''}`;
  const response = await fetch(url);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}
async function mutate<T>(path: string, input: unknown): Promise<T> {
  const response = await fetch(`${baseUrl()}/trpc/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return (JSON.parse(body) as { result: { data: T } }).result.data;
}
async function fixture() {
  const projects = await query<Array<{ id: string }>>('projectRouter.queryProjects');
  const agents = await query<Array<{ id: string; name: string }>>('agentRouter.queryAgents');
  const agent = agents.find((item) => item.name === 'Jev E2E Agent');
  if (!agent) throw new Error('Jev E2E Agent fixture missing');
  return { projectId: projects[0]!.id, agentId: agent.id };
}
async function choiceModelId(): Promise<string> {
  const models = await query<Array<{ id: string; interactionKind?: string }>>('modelRouter.queryModels');
  const model = models.find((item) => item.interactionKind === 'choice');
  if (!model) throw new Error('Typed choice model fixture missing');
  return model.id;
}

// Decision Card v2 — a valid SINGLE-DECISION graph (one `decision` entry + `completed`/`blocked`
// terminals) whose assembly routes the `can_complete` choice to a terminal by precedence. The
// shipped preset is assembly-less (its composite ports never fan out to a terminal at runtime),
// so this test authors an explicit assembly route to exercise a full, terminal-reaching run and
// keep the executed-path assertions deterministic.
type DecisionGraph = {
  version: 1;
  revision: number;
  entryNodeId: string;
  maxSteps: number;
  maxProviderCalls: number;
  nodes: unknown[];
  edges: unknown[];
  defaultResponses: unknown[];
};
const singleDecisionGraph = (maxSteps = 12): DecisionGraph => ({
  version: 1,
  revision: 0,
  entryNodeId: 'decision',
  maxSteps,
  maxProviderCalls: 48,
  nodes: [
    {
      id: 'decision',
      kind: 'decision',
      prompt: 'Decide whether the request can be completed with the authorized capabilities.',
      enabled: true,
      order: 0,
      questions: [
        {
          id: 'can_complete',
          kind: 'choice',
          prompt: 'Can the request be completed now?',
          options: [
            { id: 'complete', description: 'Yes — deliver the answer to the user' },
            { id: 'block', description: 'No — stop because no authorized action makes progress' },
          ],
          sources: [],
        },
      ],
      assembly: {
        routes: [
          { id: 'to_completed', when: [{ kind: 'choiceIs', questionId: 'can_complete', optionId: 'complete' }], to: 'to_completed' },
          { id: 'to_blocked', when: [{ kind: 'choiceIs', questionId: 'can_complete', optionId: 'block' }], to: 'to_blocked' },
        ],
      },
    },
    { id: 'completed', kind: 'terminal', result: 'completed', reason: 'Entregar a resposta ao usuário.' },
    { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Não foi possível atender ao pedido com as Tools disponíveis.' },
  ],
  edges: [
    { id: 'route_completed', from: 'decision', port: 'route:to_completed', to: 'completed', priority: 0, enabled: true },
    { id: 'route_blocked', from: 'decision', port: 'route:to_blocked', to: 'blocked', priority: 1, enabled: true },
    { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: 2, enabled: true },
    { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: 3, enabled: true },
  ],
  defaultResponses: [],
});

test.describe('embedded System 1 Decision', () => {
  test('persists an edited embedded Decision on a System 1 Agent without a Workshop engine', async ({ page }) => {
    const { projectId } = await fixture();
    const modelId = await choiceModelId();
    // Decision Card v2 — no Workshop engine is created. A System 1 agent (choice model) is born
    // with the embedded single-Decision preset (agent.decisionGraph is the single source of truth).
    const agent = await mutate<{ id: string; decisionGraph?: { entryNodeId?: string } }>('agentRouter.createAgent', {
      name: `Embedded E2E ${Date.now()}`,
      scopeProjectId: projectId,
      modelId,
    });
    expect(agent.decisionGraph?.entryNodeId).toBe('decision');
    try {
      // Edit the embedded Decision directly (the "Perguntas & Decisão" section persists via
      // agentRouter.updateAgent; editing through the API mirrors that persistence path
      // deterministically). Then confirm the change round-trips on the agent, not on any engine.
      await mutate('agentRouter.updateAgent', { id: agent.id, decisionGraph: singleDecisionGraph(9) });
      const agents = await query<Array<{ id: string; decisionGraph?: { maxSteps: number; entryNodeId?: string } }>>('agentRouter.queryAgentsByProject', {
        projectId,
      });
      const persisted = agents.find((item) => item.id === agent.id)?.decisionGraph;
      expect(persisted?.maxSteps).toBe(9);
      expect(persisted?.entryNodeId).toBe('decision');
      // The runtime tab shows the embedded "Perguntas & Decisão" section for a System 1 agent and
      // never a Workshop "Engine System 1" picker (the engine resource was removed in Phase D/F).
      await page.goto(`/projects/${projectId}/harness/workshop/agents/${agent.id}/identity`);
      await expect(page.getByRole('region', { name: /Perguntas & Decisão|Questions & Decision|Preguntas y Decisión/ })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('combobox', { name: 'Engine System 1' })).toHaveCount(0);
    } finally {
      await mutate('agentRouter.deleteAgent', { id: agent.id });
    }
  });

  test('keeps model and ACP choices visible without any Workshop engine picker', async ({ page }) => {
    const { projectId } = await fixture();
    const temporary = await mutate<{ id: string }>('agentRouter.createAgent', {
      name: 'Runtime selector isolation',
      modelId: await choiceModelId(),
      scopeType: 'project',
      scopeProjectId: projectId,
    });
    const agentId = temporary.id;
    try {
      await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/identity`);
      await expect(page.getByRole('region', { name: /Agent engine|Engine do Agent/ })).toBeVisible();
      const kind = page.getByRole('combobox', { name: /Execution type|Tipo de execução/ });
      await expect(kind).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Engine System 1' })).toHaveCount(0);
      await kind.selectOption('system2');
      const backend = page.getByRole('combobox', { name: /System 2 backend|Backend do System 2/ });
      await expect(backend).toBeVisible();
      const acp = backend.locator('option[value="acp"]');
      if (await acp.isEnabled()) {
        await backend.selectOption('acp');
        await expect(page.getByRole('combobox', { name: /ACP provider|Provedor ACP/ })).toBeVisible();
      }
    } finally {
      await mutate('agentRouter.deleteAgent', { id: agentId });
    }
  });

  test('shows the persisted answer, route, terminal effect and revision of an actual run', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    const { projectId } = await fixture();
    const modelId = await choiceModelId();
    // A dedicated System 1 agent with an explicit assembly Decision so the run reaches a terminal.
    // Its `blocked` outcome is driven by the deterministic choice transport, and its executed path
    // is the Decision Card v2 shape: decision answer → assembly route → wired route → terminal.
    const agentName = `Run E2E ${Date.now()}`;
    const agent = await mutate<{ id: string }>('agentRouter.createAgent', {
      name: agentName,
      description: 'Deterministic embedded-Decision run',
      scopeProjectId: projectId,
      modelId,
      systemPrompt: 'Decide and return the outcome.',
    });
    try {
      await mutate('agentRouter.updateAgent', { id: agent.id, decisionGraph: singleDecisionGraph() });
      const choice = await fetch(`${baseUrl()}/__e2e/choice`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ choices: ['block'] }),
      });
      expect(choice.ok).toBe(true);
      await openAgentDraft(page, agentName);
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Run the configured Decision');
      await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
      await expect(
        page.getByRole('region', { name: 'Conversation messages' }).getByText('Não foi possível atender ao pedido com as Tools disponíveis.'),
      ).toBeVisible({ timeout: 20_000 });
      await page.goto(`/projects/${projectId}/harness/workshop/agents/${agent.id}/executions`);
      await page
        .locator('summary')
        .filter({ hasText: /Decision graph v1 · revision 0 · Engine/ })
        .first()
        .click();
      const path = page.getByRole('list', { name: 'Executed decision path' }).first();
      // Decision Card v2 executed-path shape: a `decision` step carrying the `can_complete` answer,
      // the assembly `to_blocked` route, the wired `route_blocked` edge, and the `blocked` terminal.
      await expect(path).toContainText('decision · decision');
      await expect(path).toContainText('can_complete');
      await expect(path).toContainText('to_blocked');
      await expect(path).toContainText('blocked · terminal');
      await expect(page.getByText(/Decision graph v1 · revision 0 · Engine/).first()).toBeVisible();
    } finally {
      await mutate('agentRouter.deleteAgent', { id: agent.id });
    }
  });
});
