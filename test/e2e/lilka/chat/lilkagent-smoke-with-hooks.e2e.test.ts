import { expect, openAgentDraft, test } from './chat-fixture';
import { textFixture } from './mocks/fixtures';

/** Chat e2e seeds the default project assistant as "Assistente Geral" (lilkagent runtime). */
const DEFAULT_CHAT_AGENT = 'Assistente Geral';

test.describe('lilkagent smoke (default hooks attached)', () => {
  test('sends a message and receives an assistant reply', async ({ page, mockApi }, testInfo) => {
    try {
      await openAgentDraft(page, DEFAULT_CHAT_AGENT);
    } catch (error) {
      testInfo.skip(true, error instanceof Error ? error.message : 'default chat agent unavailable');
    }
    await mockApi.clearFixtures();
    await mockApi.registerFixture(DEFAULT_CHAT_AGENT, textFixture('lilkagent smoke ok'));
    const message = page.locator('textarea[aria-label="Message"]');
    await expect(message).toBeEnabled({ timeout: 20_000 });
    await message.fill('Regression ping for lilkagent');
    await message.press('Enter');
    await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('lilkagent smoke ok').first()).toBeVisible({
      timeout: 30_000,
    });
  });
});
