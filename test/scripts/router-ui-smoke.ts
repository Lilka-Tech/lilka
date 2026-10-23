/** Browser regression against router-ui-server.ts. Prerequisites use API; routers use actual UI.
 * Start `bun test/scripts/router-ui-server.ts`, then run `bun test/scripts/router-ui-smoke.ts`.
 * ROUTER_FIREFOX_PATH optionally selects an already installed Firefox binary.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, firefox } from '@playwright/test';
import { ensureMockSignedIn } from '../e2e/lilka/mock-auth-fixture';

const server = JSON.parse(readFileSync('/tmp/lilka-router-ui-server.json', 'utf8'));
async function query(procedure: string, input?: unknown) {
  const response = await fetch(`${server.baseUrl}/trpc/${procedure}${input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`}`);
  const body = (await response.json()) as any;
  assert.ok(response.ok, JSON.stringify(body));
  return body.result.data;
}
async function save(procedure: string, input: unknown) {
  const response = await fetch(`${server.baseUrl}/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = (await response.json()) as any;
  assert.ok(response.ok, JSON.stringify(body));
  return body.result.data;
}
const provider = await save('providerRouter.createProvider', { name: 'router-local-fixture', baseUrl: server.transportUrl, apiKey: 'fixture-local' });
const candidateA = await save('modelRouter.createModel', { providerId: provider.id, name: 'router-candidate-a', supportsTools: true });
const candidateB = await save('modelRouter.createModel', { providerId: provider.id, name: 'router-candidate-b', supportsTools: true });
const decision = await save('modelRouter.createModel', { providerId: provider.id, name: 'router-decision-fixture' });
const models = await query('modelRouter.queryModels');
const choice = models.find((model: any) => model.interactionKind === 'choice');
assert.ok(choice);
const browser = await firefox.launch({ headless: true, ...(process.env.ROUTER_FIREFOX_PATH ? { executablePath: process.env.ROUTER_FIREFOX_PATH } : {}) });
const page = await browser.newPage({ baseURL: server.uiUrl, viewport: { width: 1440, height: 1100 } });
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
const evidence = '/tmp/lilka-router-ui-evidence';
mkdirSync(evidence, { recursive: true });
try {
  await page.goto(server.uiUrl);
  await ensureMockSignedIn(page);
  await page.goto(`${server.uiUrl}/projects?view=console&section=models`);
  const section = page.getByRole('region', { name: 'Modelos personalizados' });
  await expect(section).toBeVisible();
  const createRouter = async (name: string) => {
    await section.getByRole('button', { name: 'Criar modelo', exact: true }).click();
    await section.getByRole('textbox', { name: 'Nome do modelo', exact: true }).fill(name);
    await section.getByRole('combobox', { name: 'Tipo de modelo', exact: true }).selectOption('router');
    const participant = section.getByRole('combobox', { name: 'Participante 1', exact: true });
    assert.equal(await participant.locator(`option[value="${choice.id}"]`).count(), 0, 'System 1 must not be participant');
    assert.equal(await participant.locator('option').filter({ hasText: /ACP/ }).count(), 0);
    await participant.selectOption(candidateA.id);
    await section.getByRole('combobox', { name: 'Participante 2', exact: true }).selectOption(candidateB.id);
    await section.getByRole('combobox', { name: 'Modelo decisor', exact: true }).selectOption(choice.id);
    await expect(section.getByRole('button', { name: 'Salvar modelo', exact: true })).toBeEnabled();
    await section.getByRole('combobox', { name: 'Resposta final', exact: true }).selectOption('auto');
    await expect(section.getByRole('button', { name: 'Salvar modelo', exact: true })).toBeDisabled();
    assert.equal(await section.getByRole('combobox', { name: 'Modelo de síntese', exact: true }).locator(`option[value="${choice.id}"]`).count(), 0);
    await section.getByRole('combobox', { name: 'Modelo de síntese', exact: true }).selectOption(candidateA.id);
    await section.getByRole('combobox', { name: 'Resposta final', exact: true }).selectOption('select');
    await section.getByRole('combobox', { name: 'Modelo decisor', exact: true }).selectOption(decision.id);
    await page.screenshot({ path: `${evidence}/router-editor.png`, fullPage: true });
    const pending = page.waitForResponse((response) => response.url().includes('/trpc/modelRouter.saveCustomModel') && response.request().method() === 'POST');
    await section.getByRole('button', { name: 'Salvar modelo', exact: true }).click();
    const response = await pending;
    assert.ok(response.ok(), await response.text());
    await expect(section.getByText(name, { exact: true })).toBeVisible();
    return (await response.json()).result.data;
  };
  const router = await createRouter('Router UI QA one');
  const secondRouter = await createRouter('Router UI QA two');
  await page.reload();
  await expect(section.getByText('Router UI QA one', { exact: true })).toBeVisible();
  await expect(section.getByText('Router UI QA two', { exact: true })).toBeVisible();
  await page.screenshot({ path: `${evidence}/routers-persisted.png`, fullPage: true });
  const persisted = await query('modelRouter.queryModelById', { id: router.id });
  assert.equal(persisted.routerConfig.candidates.length, 2);
  assert.equal(persisted.routerConfig.decisionModel.id, decision.id);
  const secondRow = section.getByText('Router UI QA two', { exact: true }).locator('..').locator('..');
  await secondRow.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(section.getByRole('combobox', { name: 'Participante 1', exact: true })).toHaveValue(candidateA.id);
  await section.getByRole('textbox', { name: 'Nome do modelo', exact: true }).fill('Router UI QA edited');
  await section.getByRole('button', { name: 'Salvar modelo', exact: true }).click();
  await expect(section.getByText('Router UI QA edited', { exact: true })).toBeVisible();
  await section.getByText('Router UI QA edited', { exact: true }).locator('..').locator('..').getByRole('button', { name: 'Remover', exact: true }).click();
  await page.getByRole('dialog', { name: 'Remover modelo personalizado', exact: true }).getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(section.getByText('Router UI QA edited', { exact: true })).toHaveCount(0);
  assert.ok(!(await query('modelRouter.queryModels')).some((model: any) => model.id === secondRouter.id));
  console.log(JSON.stringify({ stage: 'browser-router-crud', ok: true, created: 2, edited: 1, removed: 1, rolesValidated: true }));
  const projects = await query('projectRouter.queryProjects');
  const agents = await query('agentRouter.queryAgents');
  const agent = agents.find((item: any) => item.name === 'Assistente Geral') ?? agents[0];
  await save('agentRouter.updateAgent', { id: agent.id, executionSequence: [{ type: 'model', id: router.id }] });
  await page.goto(`${server.uiUrl}/projects/${projects[0].id}/work?agent=${agent.id}`);
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await expect(composer).toBeEnabled({ timeout: 20000 });
  const messages = page.getByRole('region', { name: 'Conversation messages' });
  for (let turn = 1; turn <= 2; turn++) {
    await composer.fill(`Router integration turn ${turn}`);
    await composer.press('Enter');
    await expect(messages.getByText('ROUTER_SELECTED_B', { exact: true })).toHaveCount(turn, { timeout: 30000 });
    await expect(composer).toBeEnabled({ timeout: 15000 });
  }
  const calls = (await (await fetch(server.transportUrl)).json()) as Array<any>;
  assert.equal(calls.filter((call) => call.model === 'router-decision-fixture').length, 2);
  assert.equal(calls.filter((call) => call.model.startsWith('router-candidate-')).length, 4);
  assert.equal(await messages.getByText('ROUTER_DRAFT_A', { exact: true }).count(), 0);
  await page.screenshot({ path: `${evidence}/chat-two-decisions.png`, fullPage: true });
  console.log(JSON.stringify({ stage: 'browser-chat-router', ok: true, turns: 2, decisions: 2, candidateCalls: 4 }));
  console.log(JSON.stringify({ stage: 'browser-router-complete', ok: true, routersCreated: 2, chatTurns: 2, evidence }));
  writeFileSync(
    `${evidence}/result.json`,
    JSON.stringify(
      { routersCreated: 2, routersEdited: 1, routersRemoved: 1, rolesValidated: true, chatTurns: 2, decisions: 2, candidateCalls: 4, errors },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: `${evidence}/failure.png`, fullPage: true });
  writeFileSync(`${evidence}/failure.txt`, await page.locator('body').innerText());
  console.error(errors);
  throw error;
} finally {
  await browser.close();
}
