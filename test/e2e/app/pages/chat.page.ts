import { expect, type Locator, type Page } from '@playwright/test';

export interface SendMessageOptions {
  /** Submit via Enter key (default) or explicit Send button click. */
  method?: 'enter' | 'click';
}

export interface WaitForStreamOptions {
  timeout?: number;
}

/**
 * Page Object for Lilka's Chat surface (both Home chat and Project Work chat).
 * Centralizes composer input, send/stop controls, agent picker, streaming waits,
 * error alert inspection, tool calls, file edit diffs, and attachments.
 */
export class ChatPage {
  readonly page: Page;
  readonly composer: Locator;
  readonly sendButton: Locator;
  readonly stopButton: Locator;
  readonly continueButton: Locator;
  readonly agentPickerButton: Locator;
  readonly agentPickerPanel: Locator;
  readonly agentPickerSearchInput: Locator;
  readonly attachmentButton: Locator;
  readonly messagesRegion: Locator;
  readonly userMessages: Locator;
  readonly assistantMessages: Locator;
  readonly streamingIndicator: Locator;
  readonly errorAlerts: Locator;
  readonly toolCards: Locator;
  readonly fileEditDiffCards: Locator;
  readonly subagentDeliveryReceipts: Locator;

  constructor(page: Page) {
    this.page = page;
    this.composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
    this.sendButton = page.getByRole('button', { name: /^(Send|Enviar)$/i });
    this.stopButton = page.getByRole('button', { name: /^(Stop generation|Interromper a geração)$/i });
    this.continueButton = page.getByRole('button', { name: /^(Continue generation|Continuar geração)$/i });
    this.agentPickerButton = page
      .getByRole('combobox', { name: /^(Agent:|Select agent|Agente:|Selecionar agente)/i })
      .or(page.getByRole('button', { name: /^(Agent:|Select agent|Agente:|Selecionar agente)/i }))
      .first();
    this.agentPickerPanel = page.locator('[role="dialog"][aria-label="Agents"], [role="dialog"][aria-label="Agentes"], [role="listbox"][aria-label="Agents"]');
    this.agentPickerSearchInput = page.getByRole('textbox', { name: /Search agents|Buscar agentes/i });
    this.attachmentButton = page.getByRole('button', { name: /Attach files|Attach a file|Anexar arquivo/i });
    this.messagesRegion = page.locator('section[aria-label="Conversation messages"], section[aria-label="Mensagens da conversa"]');
    this.userMessages = page.locator(
      'article[aria-label^="User message"], article[aria-label^="Message from "], article[aria-label^="Mensagem do usuário"], article[aria-label^="Mensagem de "]',
    );
    this.assistantMessages = page.locator('article.lk-agent-response');
    this.streamingIndicator = page.locator('.lk-streaming-phrase');
    this.errorAlerts = page.getByRole('alert');
    this.toolCards = page.locator('[data-tool-call-id]');
    this.fileEditDiffCards = page.locator('[data-file-edit-diff-card="true"]');
    this.subagentDeliveryReceipts = page.getByTestId('subagent-delivery-receipt');
  }

  async waitForReady(timeout = 15_000): Promise<void> {
    await expect(this.composer).toBeVisible({ timeout });
  }

  async typeMessage(text: string): Promise<void> {
    await expect(this.composer).toBeVisible();
    await expect(this.composer).toBeEnabled();
    await this.composer.fill(text);
  }

  async sendMessage(text: string, options: SendMessageOptions = {}): Promise<void> {
    const method = options.method ?? 'enter';
    await this.typeMessage(text);
    if (method === 'click') {
      await expect(this.sendButton).toBeEnabled();
      await this.sendButton.click();
    } else {
      await this.composer.press('Enter');
    }
  }

  async waitForStreamingStart(options: WaitForStreamOptions = {}): Promise<void> {
    await expect(this.stopButton).toBeVisible({ timeout: options.timeout ?? 15_000 });
  }

  async stopGeneration(options: WaitForStreamOptions = {}): Promise<void> {
    const timeout = options.timeout ?? 15_000;
    await expect(this.stopButton).toBeVisible({ timeout });
    await this.stopButton.click();
    await expect(this.stopButton).toBeHidden({ timeout });
  }

  async waitForStreamingComplete(expectedText?: string | RegExp, options: WaitForStreamOptions = {}): Promise<void> {
    const timeout = options.timeout ?? 30_000;
    if (expectedText !== undefined) {
      await expect(this.assistantMessages.last()).toContainText(expectedText, { timeout });
    }
    await expect(this.stopButton).toBeHidden({ timeout });
  }

  async waitForAssistantReply(expectedText?: string | RegExp, options: WaitForStreamOptions = {}): Promise<string> {
    const timeout = options.timeout ?? 30_000;
    await expect(this.assistantMessages.last()).toBeVisible({ timeout });
    if (expectedText !== undefined) {
      await expect(this.assistantMessages.last()).toContainText(expectedText, { timeout });
    }
    await expect(this.stopButton).toBeHidden({ timeout });
    return (await this.assistantMessages.last().innerText()).trim();
  }

  async getLastAssistantText(): Promise<string> {
    await expect(this.assistantMessages.last()).toBeVisible();
    return (await this.assistantMessages.last().innerText()).trim();
  }

  async selectAgent(agentName: string): Promise<void> {
    await expect(this.agentPickerButton).toBeVisible();
    const tagName = await this.agentPickerButton.evaluate((element) => element.tagName.toUpperCase());

    if (tagName === 'SELECT') {
      const targetPattern = new RegExp(`^${escapeRegExp(agentName)}(?:\\s*·\\s*ACP)?$`, 'i');
      let matchedLabel: string | null = null;
      await expect
        .poll(async () => {
          const labels = await this.agentPickerButton.locator('option').allTextContents();
          matchedLabel = labels.map((label) => label.trim()).find((label) => targetPattern.test(label)) ?? null;
          return matchedLabel;
        })
        .not.toBeNull();
      await this.agentPickerButton.selectOption({ label: matchedLabel! });
      await expect(this.agentPickerButton).toHaveAttribute('aria-label', new RegExp(escapeRegExp(agentName), 'i'));
      return;
    }

    await this.agentPickerButton.click();

    if (await this.agentPickerSearchInput.isVisible()) {
      await this.agentPickerSearchInput.fill(agentName);
    }

    const option = this.page
      .getByRole('option', { name: agentName })
      .or(this.page.getByRole('button', { name: new RegExp(`^${escapeRegExp(agentName)}`, 'i') }))
      .first();
    await expect(option).toBeVisible();
    await option.click();
    await expect(this.agentPickerButton).toContainText(agentName);
  }

  async expectErrorAlert(expected?: string | RegExp, options: WaitForStreamOptions = {}): Promise<string> {
    const timeout = options.timeout ?? 15_000;
    const alert = expected ? this.errorAlerts.filter({ hasText: expected }).first() : this.errorAlerts.first();
    await expect(alert).toBeVisible({ timeout });
    return (await alert.innerText()).trim();
  }

  toolCard(toolNameOrId: string | RegExp): Locator {
    if (typeof toolNameOrId === 'string') {
      const byExactId = this.page.locator(`[data-tool-call-id="${toolNameOrId}"]`);
      return byExactId.or(this.toolCards.filter({ hasText: toolNameOrId })).first();
    }
    return this.toolCards.filter({ hasText: toolNameOrId }).first();
  }

  async expandToolCard(toolNameOrId: string | RegExp): Promise<Locator> {
    const card = this.toolCard(toolNameOrId);
    await expect(card).toBeVisible();
    const toggle = card.getByRole('button').first();
    if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false') {
      await toggle.click();
    }
    return card;
  }

  fileDiffCard(filePath: string | RegExp): Locator {
    return this.fileEditDiffCards.filter({ hasText: filePath }).first();
  }

  async attachFiles(filePaths: string | string[]): Promise<void> {
    await expect(this.attachmentButton).toBeVisible();
    const fileChooserPromise = this.page.waitForEvent('filechooser');
    await this.attachmentButton.click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(filePaths);
  }

  async openActivityInspector(messageIndex?: number): Promise<void> {
    const targetMessage = messageIndex === undefined ? this.assistantMessages.last() : this.assistantMessages.nth(messageIndex);
    await expect(targetMessage).toBeVisible();
    const inspectButton = targetMessage.getByRole('button', { name: /Inspect|Inspecionar/i });
    await expect(inspectButton).toBeVisible();
    await inspectButton.click();
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
