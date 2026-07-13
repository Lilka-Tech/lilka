import type { Page } from '@playwright/test';
import { expect, test } from '../code-fixture';
import { codeChatPanel, ensureCodeChatOpen, waitForCodeExplorer } from '../helpers/code-ui';
import { errorResponse, multiStepResponse, reasoningResponse, textResponse, toolCallResponse } from '../helpers/fixture-builders';

const AGENT_NAME = 'E2E Agent';

// Cowork agent chat: pick an agent via the WorkLauncher ("Novo" → Chat mode →
// agent), which starts a chat in CodeChatPanel. Messages stream in real time and
// render as user/assistant bubbles with tool calls.

function panel(page: Page) {
  return codeChatPanel(page);
}

async function openCoworkChat(page: Page) {
  await page.reload();
  await waitForCodeExplorer(page);
  await ensureCodeChatOpen(page);
}

async function pickAgent(page: Page, agentName: string) {
  await openCoworkChat(page);
  await page.getByRole('button', { name: 'Iniciar novo trabalho' }).click();
  await page.getByRole('button', { name: 'Selecionar modo Chat' }).click();
  // Match by the exact agent-name label so seeded agencies' agents (whose
  // descriptions may contain the same words) don't cause ambiguity.
  await page
    .getByRole('menuitem')
    .filter({ has: page.getByText(agentName, { exact: true }) })
    .first()
    .click();
  await expect(panel(page).locator('textarea')).toBeEnabled({ timeout: 10_000 });
}

async function sendMessage(page: Page, text: string, key: 'Enter' | 'Meta+Enter' | 'Control+Enter' = 'Enter') {
  const textarea = panel(page).locator('textarea');
  await textarea.fill(text);
  await textarea.press(key);
}

test.describe('Code Chat: Agent Conversations', () => {
  test('sends message and receives text response', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Hello from the code assistant'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Help me with this code');

    await expect(panel(page).getByText('Help me with this code')).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).getByText('Hello from the code assistant')).toBeVisible({ timeout: 15_000 });
  });

  test('renders tool-call with tool name visible', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, toolCallResponse('file_read', { path: '/tmp/test.ts' }, 'file content', 'I read the file for you.'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Read the file');

    await expect(panel(page).getByText('file_read').first()).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).getByText('I read the file for you.')).toBeVisible({ timeout: 15_000 });
  });

  test('renders multi-step tool calls', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(
      AGENT_NAME,
      multiStepResponse(
        [
          { toolName: 'file_read', input: { path: 'src/main.ts' }, output: 'export function hello() {}' },
          { toolName: 'file_write', input: { path: 'src/main.ts', content: 'updated' }, output: 'Written' },
        ],
        'I updated the file.',
      ),
    );

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Update main.ts');

    await expect(panel(page).getByText('file_read').first()).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).getByText('file_write').first()).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).getByText('I updated the file.')).toBeVisible({ timeout: 15_000 });
  });

  test('renders error state on stream failure', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, errorResponse('Something went wrong'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Trigger error');

    await expect(
      panel(page)
        .getByText(/Não conseguimos concluir a resposta/)
        .or(panel(page).getByText(/Something went wrong/)),
    ).toBeVisible({ timeout: 15_000 });
  });

  test('renders reasoning response', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, reasoningResponse('Let me think about this...', 'Here is the answer.'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Think about this');

    await expect(panel(page).getByText('Here is the answer.')).toBeVisible({ timeout: 15_000 });
  });

  test('empty message is blocked (send button disabled)', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Should not appear'));

    await pickAgent(page, AGENT_NAME);

    await expect(panel(page).getByRole('button', { name: 'Enviar' })).toBeDisabled();
  });

  test('textarea re-enables after streaming completes', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Response while streaming'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Start streaming');

    await expect(panel(page).getByText('Response while streaming')).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).locator('textarea')).toBeEnabled();
  });

  test('Cmd+Enter also sends message', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Received via cmd enter'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Cmd enter test', 'Meta+Enter');

    await expect(panel(page).getByText('Cmd enter test')).toBeVisible({ timeout: 10_000 });
    await expect(panel(page).getByText('Received via cmd enter')).toBeVisible({ timeout: 15_000 });
  });

  test('Ctrl+Enter also sends message', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Received via ctrl enter'));

    await pickAgent(page, AGENT_NAME);
    await sendMessage(page, 'Ctrl enter test', 'Control+Enter');

    await expect(panel(page).getByText('Ctrl enter test')).toBeVisible({ timeout: 10_000 });
    await expect(panel(page).getByText('Received via ctrl enter')).toBeVisible({ timeout: 15_000 });
  });

  test('multiple sequential messages in same conversation', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('First answer'));
    await mockApi.registerFixture(AGENT_NAME, textResponse('Second answer'));

    await pickAgent(page, AGENT_NAME);

    await sendMessage(page, 'First question');
    await expect(panel(page).getByText('First answer')).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).locator('textarea')).toBeEnabled({ timeout: 15_000 });

    await panel(page).locator('textarea').fill('Second question');
    await panel(page).getByRole('button', { name: 'Enviar' }).click();
    await expect(panel(page).getByText('Second question')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => mockApi.generationLog()).toHaveLength(2);
    await expect(panel(page).getByText('Second answer')).toBeVisible({ timeout: 15_000 });

    await expect(panel(page).getByText('First question')).toBeVisible();
    await expect(panel(page).getByText('Second question')).toBeVisible();
  });
});
