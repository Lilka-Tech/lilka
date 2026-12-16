import { expect, type Locator, type Page } from '@playwright/test';

export type HarnessSectionId =
  | 'agents'
  | 'lines'
  | 'tasks'
  | 'conversations'
  | 'commands'
  | 'memories'
  | 'skills'
  | 'hooks'
  | 'tools'
  | 'knowledge'
  | 'secrets'
  | 'recordings'
  | 'triggers'
  | 'improvements'
  | 'browser'
  | 'general';

const SECTION_LABEL_PATTERNS: Record<HarnessSectionId, RegExp> = {
  agents: /^(Agents|Agentes)(\s+\d+)?$/i,
  lines: /^Lines(\s+\d+)?$/i,
  tasks: /^(Tasks and runs|Tarefas e execuções|Tasks)(\s+\d+)?$/i,
  conversations: /^(Conversations|Conversas)(\s+\d+)?$/i,
  commands: /^(Commands|Comandos)(\s+\d+)?$/i,
  memories: /^(Memories|Memórias)(\s+\d+)?$/i,
  skills: /^Skills(\s+\d+)?$/i,
  hooks: /^Hooks(\s+\d+)?$/i,
  tools: /^Tools(\s+\d+)?$/i,
  knowledge: /^Knowledge(\s+\d+)?$/i,
  secrets: /^(Secrets|Segredos)(\s+\d+)?$/i,
  recordings: /^(Recordings|Gravações)(\s+\d+)?$/i,
  triggers: /^Triggers(\s+\d+)?$/i,
  improvements: /^(Improvements|Melhorias)(\s+\d+)?$/i,
  browser: /^(Browser|Navegador)(\s+\d+)?$/i,
  general: /^(Settings|Configuração|Configurações|General|Geral)$/i,
};

/**
 * Page Object for the Project Harness surface (`/projects/:projectId/harness/resources/:sectionId`):
 * - Section navigation across General, Agents, Lines, Skills, Hooks, Triggers, Tools, Memories, Secrets, Browser
 * - `.agents/` portable harness sync status & trigger helpers
 */
export class HarnessPage {
  readonly page: Page;
  readonly shell: Locator;
  readonly explorer: Locator;
  readonly projectNameInput: Locator;
  readonly localFolderInput: Locator;
  readonly saveChangesButton: Locator;
  readonly syncActiveBadge: Locator;
  readonly dotAgentsPathText: Locator;
  readonly controlFolderInput: Locator;
  readonly applyControlFolderButton: Locator;
  readonly syncNowButton: Locator;
  readonly validatingStatus: Locator;

  constructor(page: Page) {
    this.page = page;
    this.shell = page.locator('[data-harness-shell]');
    this.explorer = page.locator('[data-harness-explorer]');
    this.projectNameInput = page.getByLabel(/Project name|Nome do projeto/i);
    this.localFolderInput = page.getByLabel(/Local folder|Pasta local/i);
    this.saveChangesButton = page.getByRole('button', { name: /^(Save changes|Salvar alterações|Saved|Salvo|Saving|Salvando)/i });
    this.syncActiveBadge = this.shell.getByText(/Sync active|Sincronização ativa|Sincronizado/i);
    this.dotAgentsPathText = this.shell.getByText(/\.agents/);
    this.controlFolderInput = page.getByLabel(/Control folder|Pasta de controle/i).first();
    this.applyControlFolderButton = page.getByRole('button', { name: /^(Apply|Aplicar)$/i });
    this.syncNowButton = page.getByRole('button', { name: /Sync now|Sincronizar agora|Sync/i });
    this.validatingStatus = this.shell.getByText(/Validating|Validando/i);
  }

  async goto(projectId: string, section: HarnessSectionId = 'agents'): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/${encodeURIComponent(section)}`);
    await expect(this.shell).toBeVisible();
  }

  sectionButton(section: HarnessSectionId): Locator {
    return this.explorer.getByRole('button', { name: SECTION_LABEL_PATTERNS[section] });
  }

  async selectSection(section: HarnessSectionId): Promise<void> {
    const button = this.sectionButton(section);
    await expect(button).toBeVisible();
    await button.click();
    await expect(this.page).toHaveURL(new RegExp(`/harness/resources/${section}(?:/|$)`));
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }

  async expectSectionActive(section: HarnessSectionId): Promise<void> {
    await expect(this.sectionButton(section)).toHaveAttribute('aria-pressed', 'true');
  }

  async openGeneral(): Promise<void> {
    await this.selectSection('general');
    await expect(this.projectNameInput).toBeVisible();
  }

  async openAgents(): Promise<void> {
    await this.selectSection('agents');
  }

  async openLines(): Promise<void> {
    await this.selectSection('lines');
  }

  async openSkills(): Promise<void> {
    await this.selectSection('skills');
  }

  async openHooks(): Promise<void> {
    await this.selectSection('hooks');
  }

  async openTriggers(): Promise<void> {
    await this.selectSection('triggers');
  }

  async openTools(): Promise<void> {
    await this.selectSection('tools');
  }

  async openMemories(): Promise<void> {
    await this.selectSection('memories');
  }

  async openSecrets(): Promise<void> {
    await this.selectSection('secrets');
  }

  async openBrowser(): Promise<void> {
    await this.selectSection('browser');
  }

  /**
   * Opens the General harness section, which triggers `harnessRouter.ensureSharingFromDisk`
   * when the project workspace's `.agents/` folder is not yet adopted, and waits until
   * validation finishes and the `.agents/` path is rendered.
   */
  async ensureDotAgentsSynced(projectId: string): Promise<void> {
    const adoptedResponse = this.page.waitForResponse(
      async (res) => {
        if (res.status() !== 200 || !res.url().includes('/trpc/projectRouter.queryProjectById')) {
          return false;
        }
        try {
          const body = (await res.json()) as {
            result?: { data?: { harnessAdoptionStatus?: string; harnessSharingEnabled?: boolean } };
          };
          return body?.result?.data?.harnessAdoptionStatus === 'adopted' && Boolean(body?.result?.data?.harnessSharingEnabled);
        } catch {
          return false;
        }
      },
      { timeout: 15_000 },
    );
    await this.goto(projectId, 'general');
    await expect(this.projectNameInput).toBeVisible();
    await adoptedResponse;
    await expect(this.validatingStatus).toBeHidden({ timeout: 15_000 });
    await expect(this.dotAgentsPathText.first()).toBeVisible({ timeout: 15_000 });
  }

  async triggerSyncIfAvailable(): Promise<void> {
    if (await this.syncNowButton.isVisible()) {
      await this.syncNowButton.click();
      await expect(this.syncNowButton).toBeHidden({ timeout: 15_000 });
    }
  }
}
