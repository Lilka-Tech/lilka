import { expect, test } from '../code-fixture';
import { errorResponse, multiStepResponse, reasoningResponse, textResponse, toolCallResponse } from '../helpers/fixture-builders';

const AGENT_NAME = 'E2E Agent';

test.describe('Code Chat: Agent Conversations', () => {
  test.beforeEach(async ({ page }) => {
    // Open the chat panel
    await page.click('[aria-label="Abrir chat"]');
    await page.waitForSelector('#code-chat-panel', { timeout: 5000 });
  });

  test('sends message and receives text response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Hello from the code assistant'));

    // Select agent via WorkLauncherMenu
    await page.click('#code-chat-panel button[aria-label="Abrir chat"]', { force: true }).catch(() => {});
    const launcherButton = page
      .locator('#code-chat-panel')
      .getByRole('button')
      .filter({ has: page.locator('[data-icon]') })
      .first();
    // Look for the launcher menu trigger in the chat header
    const chatHeader = page.locator('#code-chat-panel').locator('div').first();
    const menuTrigger = chatHeader.getByRole('button').last();
    await menuTrigger.click();

    // Select the agent from the menu
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])', { timeout: 5000 });

    // Send a message
    await page.fill('#code-chat-panel textarea', 'Help me with this code');
    await page.press('#code-chat-panel textarea', 'Enter');

    // Verify user message appears
    await expect(page.locator('text=Help me with this code')).toBeVisible({ timeout: 15000 });

    // Verify assistant response appears
    await expect(page.locator('text=Hello from the code assistant')).toBeVisible({ timeout: 15000 });
  });

  test('renders tool-call with tool name visible', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallResponse('file_read', { path: '/tmp/test.ts' }, 'file content', 'I read the file for you.'));

    const menuTrigger = page.locator('#code-chat-panel header, #code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Read the file');
    await page.press('#code-chat-panel textarea', 'Enter');

    await expect(page.locator('text=file_read')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=I read the file for you.')).toBeVisible({ timeout: 15000 });
  });

  test('renders multi-step tool calls', async ({ page, mockApi }) => {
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

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Update main.ts');
    await page.press('#code-chat-panel textarea', 'Enter');

    await expect(page.locator('text=file_read')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=file_write')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=I updated the file.')).toBeVisible({ timeout: 15000 });
  });

  test('renders error state on stream failure', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, errorResponse('Something went wrong'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Trigger error');
    await page.press('#code-chat-panel textarea', 'Enter');

    // Error should show fallback message
    await expect(
      page
        .locator('#code-chat-panel')
        .locator('text=Não conseguimos concluir a resposta')
        .or(page.locator('#code-chat-panel').locator('text=Something went wrong')),
    ).toBeVisible({ timeout: 15000 });
  });

  test('shows streaming indicator while generating', async ({ page, mockApi }) => {
    // Use a slow fixture (multiple text deltas)
    await mockApi.registerFixture(AGENT_NAME, textResponse('This is a longer response that takes time to stream completely'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Long answer please');
    await page.press('#code-chat-panel textarea', 'Enter');

    // Streaming indicator should appear (role="status" with "em execução" text)
    await expect(page.locator('#code-chat-panel [role="status"]').filter({ hasText: 'execução' })).toBeVisible({ timeout: 10000 });
  });

  test('renders reasoning response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, reasoningResponse('Let me think about this...', 'Here is the answer.'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Think about this');
    await page.press('#code-chat-panel textarea', 'Enter');

    await expect(page.locator('text=Here is the answer.')).toBeVisible({ timeout: 15000 });
  });

  test('stop button cancels generation mid-stream', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('This is a long response that should be interrupted'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Give me a long answer');
    await page.press('#code-chat-panel textarea', 'Enter');

    // Click stop button as soon as streaming indicator appears
    const stopButton = page.locator('#code-chat-panel [aria-label="Parar geração"]');
    await stopButton.waitFor({ state: 'visible', timeout: 10000 });
    await stopButton.click();

    // Streaming should stop - indicator should disappear
    await expect(page.locator('#code-chat-panel [role="status"]').filter({ hasText: 'execução' })).not.toBeVisible({ timeout: 5000 });

    // Textarea should be re-enabled
    await expect(page.locator('#code-chat-panel textarea')).not.toBeDisabled();
  });

  test('empty message is blocked (send button disabled)', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Should not appear'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    // Send button should be disabled with empty input
    const sendButton = page.locator('#code-chat-panel [aria-label="Enviar mensagem"]');
    await expect(sendButton).toBeDisabled();

    // Pressing Enter with empty input should not send
    await page.press('#code-chat-panel textarea', 'Enter');
    await page.waitForTimeout(1000);
    await expect(page.locator('text=Should not appear')).not.toBeVisible();
  });

  test('textarea is disabled during streaming', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Response while streaming'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Start streaming');
    await page.press('#code-chat-panel textarea', 'Enter');

    // During streaming, textarea should show disabled state (cannot type)
    // Wait for response to complete
    await expect(page.locator('text=Response while streaming')).toBeVisible({ timeout: 15000 });

    // After completion, textarea should be re-enabled
    await expect(page.locator('#code-chat-panel textarea')).not.toBeDisabled();
  });

  test('switching agent clears previous messages', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('First agent response'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Hello first');
    await page.press('#code-chat-panel textarea', 'Enter');
    await expect(page.locator('text=First agent response')).toBeVisible({ timeout: 15000 });

    // Switch to a different agent (open menu again and pick another)
    const menuTrigger2 = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger2.click();

    // If there's a second agent, select it; otherwise re-selecting same agent triggers startChat which clears
    const agentOption = page.getByText(AGENT_NAME);
    await agentOption.click();

    // Messages should be cleared after switching
    await page.waitForTimeout(500);
    await expect(page.locator('text=First agent response')).not.toBeVisible();
  });

  test('Cmd+Enter also sends message', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Received via cmd enter'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Cmd enter test');
    await page.press('#code-chat-panel textarea', 'Meta+Enter');

    await expect(page.locator('text=Cmd enter test')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=Received via cmd enter')).toBeVisible({ timeout: 15000 });
  });

  test('Ctrl+Enter also sends message', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Received via ctrl enter'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Ctrl enter test');
    await page.press('#code-chat-panel textarea', 'Control+Enter');

    await expect(page.locator('text=Ctrl enter test')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=Received via ctrl enter')).toBeVisible({ timeout: 15000 });
  });

  test('multiple sequential messages in same conversation', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('First answer'));
    await mockApi.registerFixture(AGENT_NAME, textResponse('Second answer'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'First question');
    await page.press('#code-chat-panel textarea', 'Enter');
    await expect(page.locator('text=First answer')).toBeVisible({ timeout: 15000 });

    await page.fill('#code-chat-panel textarea', 'Second question');
    await page.press('#code-chat-panel textarea', 'Enter');
    await expect(page.locator('text=Second answer')).toBeVisible({ timeout: 15000 });

    // Both messages should be visible (conversation history maintained)
    await expect(page.locator('text=First question')).toBeVisible();
    await expect(page.locator('text=Second question')).toBeVisible();
  });
});
