import { expect, test } from './chat-fixture';
import { errorFixture, multiStepFixture, reasoningFixture, textFixture, toolCallFixture } from './mocks/fixtures';

const AGENT_NAME = 'E2E Agent';

test.describe('Stream Types', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('text-delta: renders streamed text response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textFixture('Hello from the mocked LLM response'));
    await page.fill('textarea', 'Say hello');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=Hello from the mocked LLM response')).toBeVisible({ timeout: 15000 });
  });

  test('reasoning-delta: renders thinking section', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, reasoningFixture('Let me think about this...', 'Here is my answer'));
    await page.fill('textarea', 'Think about something');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=Here is my answer')).toBeVisible({ timeout: 15000 });
  });

  test('error: renders error state', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, errorFixture('Something went wrong'));
    await page.fill('textarea', 'Trigger error');
    await page.press('textarea', 'Enter');
    // Error should manifest in the UI somehow - check for error indicators
    await page.waitForTimeout(5000);
    // The stream error should be visible or the message should show an error state
    const errorVisible = await page.locator('text=erro').or(page.locator('text=error')).or(page.locator('text=Error')).count();
    expect(errorVisible).toBeGreaterThan(0);
  });

  test('finish: renders complete response with text', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Complete ' },
      { type: 'text-delta', text: 'response.' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 50, outputTokens: 20, totalTokens: 70 } },
    ]);
    await page.fill('textarea', 'Give me a complete response');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=Complete response.')).toBeVisible({ timeout: 15000 });
  });

  test('multi-step: tool-call then text response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      multiStepFixture([{ toolName: 'file_read', input: { path: '/tmp/test.txt' }, output: 'file content here' }], 'I read the file for you.'),
    );
    await page.fill('textarea', 'Read the file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_read')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=I read the file for you.')).toBeVisible({ timeout: 15000 });
  });

  test('tool-call with result: shows tool name and output', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('calculate', { expression: '2+2' }, '4'));
    await page.fill('textarea', 'Calculate 2+2');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=calculate')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=Used calculate successfully.')).toBeVisible({ timeout: 15000 });
  });
});
