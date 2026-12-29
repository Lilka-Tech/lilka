import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type APIRequestContext, expect, test } from '@playwright/test';
import { createPageObjects, E2EControlClient } from './pages';

const BASE_SEED = {
  userSettings: {
    interfaceLanguage: 'en' as const,
    onboardingCompleted: true,
    chatTitleEnabled: false,
  },
  provider: {
    name: 'e2e-fixture',
    modelName: 'e2e-model',
  },
};

async function grantBuiltinToolsToAgent(request: APIRequestContext, baseUrl: string, agentId: string, toolNames: string[]): Promise<void> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const toolsRes = await request.get(`${normalizedBase}/trpc/toolRouter.queryTools`);
  expect(toolsRes.ok(), `GET toolRouter.queryTools failed (${toolsRes.status()}): ${await toolsRes.text()}`).toBe(true);
  const toolsPayload = (await toolsRes.json()) as { result?: { data?: Array<{ id: string; name: string }> } };
  const allTools = toolsPayload.result?.data ?? [];

  const toolPermissions = toolNames.map((name) => {
    const match = allTools.find((tool) => tool.name === name);
    if (!match) {
      throw new Error(`Expected builtin tool "${name}" in toolRouter.queryTools (found ${allTools.length} tools)`);
    }
    return { kind: 'tool' as const, toolId: match.id };
  });

  const updateRes = await request.post(`${normalizedBase}/trpc/agentRouter.updateAgent`, {
    data: {
      id: agentId,
      toolCallPermissions: toolPermissions,
    },
  });
  expect(updateRes.ok(), `POST agentRouter.updateAgent failed (${updateRes.status()}): ${await updateRes.text()}`).toBe(true);
}

test.describe('Chat Streaming, Workspace Tools, Cancel, Error Recovery & ACP @smoke', () => {
  let control: E2EControlClient;
  let pageErrors: Error[];

  test.beforeEach(async ({ page, request, baseURL }) => {
    pageErrors = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error);
    });

    control = new E2EControlClient({ baseUrl: baseURL, request });
    await control.reset({ seed: BASE_SEED });
  });

  test.afterEach(() => {
    expect(pageErrors, `Unexpected uncaught page errors: ${pageErrors.map((err) => err.message).join('; ')}`).toEqual([]);
  });

  test('streams a real model-http reply in draft chat and persists conversation across reload @smoke', async ({ page }) => {
    const { appShell, chat } = createPageObjects(page);
    const promptText = 'Confirm E2E streaming persistence pipeline';
    const expectedReply = 'Streamed via real loopback OpenAI server and persisted to SQLite.';

    await control.enqueueModel({
      id: 'home-stream-turn',
      model: 'e2e-model',
      stream: true,
      chunks: ['Streamed via real loopback ', 'OpenAI server and persisted to SQLite.'],
      finishReason: 'stop',
    });

    await appShell.gotoHome();
    await chat.waitForReady();
    await chat.sendMessage(promptText);

    await expect(chat.userMessages.last()).toContainText(promptText);
    const reply = await chat.waitForAssistantReply(expectedReply);
    expect(reply).toContain(expectedReply);

    const captured = await control.getModelRequests();
    expect(captured.requests.length).toBeGreaterThanOrEqual(1);
    expect(captured.requests[0]!.model).toBe('e2e-model');
    expect(captured.requests[0]!.stream).toBe(true);
    expect(JSON.stringify(captured.requests[0]!.messages)).toContain(promptText);

    // Reload the page completely and verify the persisted conversation and both messages remain intact.
    await page.reload();
    await chat.waitForReady();
    const persistedThread = page.locator('li.lk-conversation-row:not([data-draft="true"]) button[data-conv-id]').first();
    await expect(persistedThread).toBeVisible();
    await persistedThread.click();
    await expect(chat.userMessages.last()).toContainText(promptText);
    await expect(chat.assistantMessages.last()).toContainText(expectedReply);
  });

  test('executes real file_write and file_read workspace tools end-to-end with tool cards and disk effects @smoke', async ({ page, request, baseURL }) => {
    const targetRelPath = 'notes/e2e-tool-proof.txt';
    const filePayload = 'E2E_REAL_DISK_PAYLOAD_8842';
    const promptText = `Write and verify ${targetRelPath}`;

    const seeded = await control.seed({
      provider: BASE_SEED.provider,
      project: {
        name: 'Tool Execution Project',
        files: {
          'notes/.keep': '',
        },
        gitInit: true,
      },
      agent: {
        name: 'Workspace Tool Runner',
        systemPrompt: 'Execute workspace filesystem tools accurately.',
        projectId: 'seeded',
      },
    });

    const project = seeded.project!;
    const toolAgent = seeded.agents.find((agent) => agent.name === 'Workspace Tool Runner')!;
    expect(project.localFolderPath).toBeTruthy();

    await grantBuiltinToolsToAgent(request, baseURL ?? 'http://127.0.0.1:5181', toolAgent.id, ['file_write', 'file_read']);

    await control.enqueueModel([
      {
        id: 'tool-turn-1-write',
        model: 'e2e-model',
        stream: true,
        toolCalls: [
          {
            id: 'call-e2e-file-write',
            name: 'execute_tools',
            arguments: {
              name: 'file_write',
              arguments: { path: targetRelPath, content: filePayload },
            },
          },
        ],
        finishReason: 'tool_calls',
      },
      {
        id: 'tool-turn-2-read',
        model: 'e2e-model',
        stream: true,
        toolCalls: [
          {
            id: 'call-e2e-file-read',
            name: 'execute_tools',
            arguments: {
              name: 'file_read',
              arguments: { path: targetRelPath },
            },
          },
        ],
        finishReason: 'tool_calls',
      },
      {
        id: 'tool-turn-3-final',
        model: 'e2e-model',
        stream: true,
        chunks: ['Disk verification complete: ', filePayload],
        finishReason: 'stop',
      },
    ]);

    const { work, chat } = createPageObjects(page);
    await work.goto(project.id);
    await chat.waitForReady();
    await chat.selectAgent('Workspace Tool Runner');
    await chat.sendMessage(promptText);

    await chat.waitForAssistantReply(`Disk verification complete: ${filePayload}`);

    // Verify real file creation on disk inside the project's temp workspace.
    const writtenFilePath = path.join(project.localFolderPath!, targetRelPath);
    expect(existsSync(writtenFilePath)).toBe(true);
    expect(readFileSync(writtenFilePath, 'utf8')).toBe(filePayload);

    // Expand the completed activity summary ("2 actions") and verify both tool cards are visible in the chat UI.
    const activityToggle = chat.assistantMessages.last().getByRole('button', { name: /Show activity details|Mostrar detalhes da atividade/i });
    await expect(activityToggle).toBeVisible();
    await expect(activityToggle).toContainText(/2/);
    await activityToggle.click();

    await expect(chat.toolCards.first()).toBeVisible();
    await expect.poll(() => chat.toolCards.count()).toBeGreaterThanOrEqual(2);

    // Verify model-http received the real tool outputs in turns 2 and 3.
    const captured = await control.getModelRequests();
    expect(captured.requests.length).toBe(3);
    expect(JSON.stringify(captured.requests[1]!.messages)).toContain('Successfully wrote');
    expect(JSON.stringify(captured.requests[2]!.messages)).toContain(filePayload);
  });

  test('cancels an active stream deterministically via barrier and recovers on follow-up message @smoke', async ({ page }) => {
    const barrierId = 'e2e-cancel-stream-barrier';
    const seeded = await control.seed({
      provider: BASE_SEED.provider,
      project: {
        name: 'Stream Cancel Project',
        files: { 'README.md': '# Stream Cancel Project\n' },
        gitInit: true,
      },
      agent: {
        name: 'Cancel Stream Runner',
        projectId: 'seeded',
      },
    });

    const { work, chat } = createPageObjects(page);
    await work.goto(seeded.project!.id);
    await chat.waitForReady();

    await control.enqueueModel({
      id: 'cancel-barrier-turn',
      model: 'e2e-model',
      stream: true,
      chunks: [{ text: 'Streaming started before barrier. ' }, { barrier: barrierId }, { text: 'POST_BARRIER_MUST_NOT_RENDER' }],
      expectedOutcome: 'cancelled',
      finishReason: 'stop',
    });

    try {
      await chat.sendMessage('Start long stream to cancel');
      await chat.waitForStreamingStart();
      await expect(chat.assistantMessages.last()).toContainText('Streaming started before barrier.');

      await chat.stopGeneration();
      await expect(chat.composer).toBeEnabled();
      await expect(chat.assistantMessages.last()).not.toContainText('POST_BARRIER_MUST_NOT_RENDER');
    } finally {
      await control.releaseBarrier(barrierId);
    }

    // Verify the same conversation cleanly accepts and streams a follow-up prompt.
    const followUpReply = 'Follow-up turn succeeded cleanly after cancellation.';
    await control.enqueueModel({
      id: 'post-cancel-followup',
      model: 'e2e-model',
      stream: true,
      text: followUpReply,
      finishReason: 'stop',
    });

    await chat.sendMessage('Continue with a fresh prompt');
    await chat.waitForAssistantReply(followUpReply);
    await expect(chat.assistantMessages.last()).toContainText(followUpReply);
  });

  test('surfaces visible error alert on HTTP 500 failure and recovers on subsequent turn @smoke', async ({ page }) => {
    const seeded = await control.seed({
      provider: BASE_SEED.provider,
      project: {
        name: 'Error Recovery Project',
        files: { 'README.md': '# Error Recovery Project\n' },
        gitInit: true,
      },
      agent: {
        name: 'Error Recovery Runner',
        projectId: 'seeded',
      },
    });

    const errorPrompt = 'Trigger deterministic HTTP 500 upstream outage';
    const recoveryPrompt = 'Confirm recovery after outage';
    const recoveryReply = 'Recovered cleanly after upstream HTTP 500 error.';

    // Enqueue matched HTTP 500 turns so Vercel AI SDK's built-in retries all see HTTP 500 cleanly.
    const errorTurn = {
      model: 'e2e-model',
      match: { lastUserMessage: errorPrompt },
      status: 500,
      errorMessage: 'E2E scripted HTTP 500 upstream failure',
      errorType: 'server_error',
      expectedOutcome: 'error-response' as const,
    };
    await control.enqueueModel([
      { ...errorTurn, id: 'http-500-attempt-1' },
      { ...errorTurn, id: 'http-500-attempt-2' },
      { ...errorTurn, id: 'http-500-attempt-3' },
      { ...errorTurn, id: 'http-500-attempt-4' },
    ]);

    const { work, chat } = createPageObjects(page);
    await work.goto(seeded.project!.id);
    await chat.waitForReady();

    await chat.sendMessage(errorPrompt);
    const alertText = await chat.expectErrorAlert(/500|failure|error|erro|failed|falh/i, { timeout: 25_000 });
    expect(alertText.length).toBeGreaterThan(0);
    await expect(chat.stopButton).toBeHidden();
    await expect(chat.composer).toBeEnabled();

    const failedRequests = await control.getModelRequests();
    expect(failedRequests.requests.length).toBeGreaterThanOrEqual(1);

    // Enqueue a healthy recovery turn and confirm the chat recovers end-to-end.
    await control.enqueueModel({
      id: 'recovery-turn-ok',
      model: 'e2e-model',
      match: { lastUserMessage: recoveryPrompt },
      stream: true,
      text: recoveryReply,
      finishReason: 'stop',
    });

    await chat.sendMessage(recoveryPrompt);
    await chat.waitForAssistantReply(recoveryReply);
    await expect(chat.assistantMessages.last()).toContainText(recoveryReply);
  });

  test('streams a real ACP agent turn over JSON-RPC stdio using test/fixtures/acp/entry.mjs @smoke', async ({ page }) => {
    const acpPrompt = 'Ping real ACP stdio agent';
    const expectedAcpReply = 'ACP fixture online: streamed over real JSON-RPC stdio.';

    const seeded = await control.seed({
      provider: BASE_SEED.provider,
      acpProvider: {
        name: 'E2E Scripted ACP',
        scenario: {
          version: 1,
          id: 'e2e-acp-chat-turn',
          watchdogMs: 30_000,
          turns: [
            {
              expectedUserMessage: acpPrompt,
              steps: [
                { type: 'text', text: 'ACP fixture online: ' },
                { type: 'text', text: 'streamed over real JSON-RPC stdio.' },
              ],
            },
          ],
        },
      },
      project: {
        name: 'ACP Chat Project',
        files: { 'README.md': '# ACP Chat Project\n' },
        gitInit: true,
      },
      agent: {
        name: 'ACP Stream Runner',
        type: 'acp',
        projectId: 'seeded',
      },
    });

    expect(seeded.acpProvider?.id).toBeTruthy();

    const { work, chat } = createPageObjects(page);
    await work.goto(seeded.project!.id);
    await chat.waitForReady();
    await chat.selectAgent('ACP Stream Runner');
    await chat.sendMessage(acpPrompt);

    const reply = await chat.waitForAssistantReply(expectedAcpReply, { timeout: 30_000 });
    expect(reply).toContain(expectedAcpReply);
  });
});
