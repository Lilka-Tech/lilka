import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { selectChatAgent } from '../../chat/chat-agent-select';
import { expect, test } from '../agency-fixture';
import { textResponse } from '../helpers/fixture-builders';

test.use({ actionTimeout: 15_000 });

function agencyServerUrl() {
  return readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
}

async function query<T>(procedure: string, input?: unknown): Promise<T> {
  const response = await fetch(`${agencyServerUrl()}/trpc/${procedure}${input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`}`);
  expect(response.ok).toBe(true);
  return (await response.json()).result.data;
}

async function messageCount(conversationId: string): Promise<number> {
  const page = await query<{ messages: unknown[] }>('messageRouter.queryConversationMessagesPage', {
    conversationId,
    limit: 100,
  });
  return page.messages.length;
}

async function mutate<T>(procedure: string, input: unknown): Promise<T> {
  const response = await fetch(`${agencyServerUrl()}/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  expect(response.ok, await response.clone().text()).toBe(true);
  return (await response.json()).result.data;
}

test('chat reload retains history and manual compression executes the visible configured agent', async ({ page, agencyApi }, testInfo) => {
  test.setTimeout(120_000);
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-context-ui-')));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: workspace });
  try {
    const support = await agencyApi.seed({ agencyName: 'Context prerequisites', agents: ['Context QA'], steps: [] });
    const server = readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
    const created = await fetch(`${server}/trpc/projectRouter.createProject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Context UI QA', localFolderPath: workspace }),
    });
    expect(created.ok, await created.clone().text()).toBe(true);
    const projectId = (await created.json()).result.data.id;
    const agentId = support.agentIds['Context QA'];
    const linked = await fetch(`${server}/trpc/projectRouter.linkAgent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, agentId }),
    });
    expect(linked.ok).toBe(true);
    const hooks = `/projects/${projectId}/harness/workshop/agents/${agentId}/hooks?event=context_compression_before`;
    await page.goto(hooks);
    const event = page.getByRole('combobox', { name: 'When the Hook runs', exact: true });
    await expect(event).toHaveValue('context_compression_before');
    await page
      .getByRole('combobox', { name: / agent$/ })
      .first()
      .selectOption({ label: 'Context Compressor' });
    const engines = page.getByRole('combobox', { name: /compression engine$/ });
    // Configure the fixture explicitly; a new rule defaults to its agent engine.
    await engines.first().selectOption('conversation');
    await expect(engines.first()).toHaveValue('conversation');
    const prompt = page.getByRole('textbox', { name: /prompt template$/ }).first();
    // This is a new project rule; enter its prompt rather than assuming an inherited default is editable here.
    await prompt.fill('Preserve the QA request and verified answers. Return only a compact handoff summary.');
    const saved = page.waitForResponse((response) => response.url().includes('hookConfigurationRouter.createHook') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Save agent Hook', exact: true }).first().click();
    expect((await saved).ok()).toBe(true);
    await page.reload();
    await expect(prompt).toHaveValue('Preserve the QA request and verified answers. Return only a compact handoff summary.');

    const conversation = await mutate<{ id: string }>('conversationRouter.createConversation', {
      title: 'Context UI compression thread',
      kind: 'agent',
      surface: 'chat',
      targetId: agentId,
      targetName: 'Context QA',
      projectId,
    });
    // Do not pass `agent` in the URL together with `conversation`: ChatPage clears the active
    // conversation when both are present (agent deep-link opens a draft).
    await page.goto(`/projects/${projectId}/work?conversation=${conversation.id}`);
    await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor({ state: 'visible', timeout: 30_000 });
    await selectChatAgent(page, agentId);
    for (let index = 1; index <= 3; index++) {
      await agencyApi.registerFixture('Context QA', textResponse(`Verified answer ${index}`));
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill(`QA context request ${index}`);
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText(`Verified answer ${index}`, { timeout: 60_000 });
      await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled();
    }
    const conversationUrl = page.url();
    await page.reload();
    const history = page.getByRole('region', { name: 'Conversation messages', exact: true });
    for (let index = 1; index <= 3; index++) {
      await expect(history).toContainText(`QA context request ${index}`);
      await expect(history).toContainText(`Verified answer ${index}`);
    }
    await agencyApi.registerFixture('Context Compressor', textResponse('QA COMPACTED HANDOFF: verified answers one and two; preserve request three.'));
    await page.getByRole('button', { name: /Context window/ }).click();
    await page.getByRole('button', { name: 'Compress now', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Compress now', exact: true })).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByRole('dialog', { name: 'Context window', exact: true }).getByRole('alert')).toHaveCount(0);
    const conversationId = new URL(conversationUrl).searchParams.get('conversation');
    expect(conversationId).toBeTruthy();
    const compacted = await query<{ contextCheckpoints: Array<{ summary: string; sourceMessageCount: number }> }>('conversationRouter.queryConversationById', {
      id: conversationId,
    });
    expect(compacted.contextCheckpoints.at(-1)?.summary).toContain('QA COMPACTED HANDOFF');
    expect(compacted.contextCheckpoints.at(-1)?.sourceMessageCount).toBe(4);
    expect(await messageCount(conversationId!)).toBe(6);
    await page.reload();
    await expect(history).toContainText('Verified answer 1');
    await expect(history).toContainText('Verified answer 3');
    await page.getByRole('button', { name: /Context window/ }).click();
    const actions = page.locator('.context-compression-actions');
    const focusButton = actions.getByRole('button', { name: 'Focus this compaction', exact: true });
    await expect(focusButton).toBeHidden();
    await actions.getByRole('button', { name: 'Compress now', exact: true }).hover();
    await expect(focusButton).toBeVisible();
    await expect(focusButton.locator('svg')).toHaveCount(1);
    await expect(focusButton).toHaveText('');
    const buttonBox = await actions.getByRole('button', { name: 'Compress now', exact: true }).boundingBox();
    const actionBox = await actions.boundingBox();
    expect(buttonBox?.width).toBe(actionBox?.width);
    await page.screenshot({ path: testInfo.outputPath('context-compress-pencil.png') });
    await focusButton.click();
    await expect(page.getByRole('textbox', { name: 'Compaction focus', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('context-control-compact.png') });
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/hooks?event=context_limit_reached`);
    await expect(event).toHaveValue('context_limit_reached');
    await page
      .getByRole('combobox', { name: / agent$/ })
      .first()
      .selectOption({ label: 'Context Compressor' });
    await engines.first().selectOption('conversation');
    await prompt.fill('Preserve the QA request and verified answers. Return only a compact handoff summary.');
    const limitHookSaved = page.waitForResponse(
      (response) => response.url().includes('hookConfigurationRouter.createHook') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save agent Hook', exact: true }).first().click();
    expect((await limitHookSaved).ok()).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('context-limit-hook.png') });
    // Actual automatic limit execution, using UI to change the cap. Only model tokens are fixtures.
    await page.goto(conversationUrl);
    await agencyApi.registerFixture('Context QA', textResponse('Retained evidence '.repeat(220)));
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Record detailed evidence before the next checkpoint');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText('Retained evidence');
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: /Context window/ }).click();
    const limit = page.getByRole('slider');
    const capSaved = page.waitForResponse(
      (response) => response.url().includes('userSettingsRouter.updateUserSettings') && response.request().method() === 'POST',
    );
    await limit.evaluate((element) => {
      (element as HTMLInputElement).value = '700';
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    expect((await capSaved).ok()).toBe(true);
    await page.reload();
    await agencyApi.registerFixture('Context Compressor', textResponse('QA AUTOMATIC HANDOFF preserves retained evidence and the current request.'));
    await agencyApi.registerFixture('Context QA', textResponse('Continued after automatic compression'));
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Continue using the retained evidence');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText('Continued after automatic compression');
    const automatic = await query<{ contextCheckpoints: Array<{ summary: string }> }>('conversationRouter.queryConversationById', {
      id: conversationId,
    });
    expect(automatic.contextCheckpoints.at(-1)?.summary).toContain('QA AUTOMATIC HANDOFF');
    expect(await messageCount(conversationId!)).toBe(10);
    await page.reload();
    // Large assistant payloads collapse in the transcript; assert durable user/handoff markers.
    await expect(history).toContainText('Record detailed evidence before the next checkpoint', { timeout: 15_000 });
    await expect(history).toContainText('QA AUTOMATIC HANDOFF');
    await expect(history).toContainText('Continued after automatic compression');
    await page.getByRole('button', { name: /Context window/ }).click();

    const cleared = page.waitForResponse(
      (response) => response.url().includes('userSettingsRouter.updateUserSettings') && response.request().method() === 'POST',
    );
    await limit.press('End');
    expect((await cleared).ok()).toBe(true);
    // Active conversation remains addressable; archiving was removed from the product.
    await page.goto(conversationUrl);
    await expect(history).toContainText('QA context request 1');
    await expect(history).toContainText('Continued after automatic compression');
    await expect(page).toHaveURL(conversationUrl);
    await page.reload();
    await expect(history).toContainText('Verified answer 1');
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
