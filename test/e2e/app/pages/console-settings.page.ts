import { expect, type Locator, type Page } from '@playwright/test';
import type { HubConsoleSection, HubSettingsSection } from './app-shell.page';

export interface CreateProviderFormInput {
  name: string;
  baseUrl: string;
  apiKey?: string;
}

/**
 * Page Object for Console, Marketplace, Usage & Costs, Project Secrets/Skills, and Personal Settings:
 * - Console sections (`/projects?view=console&section=...`): Providers, Models, MCP, ACP, Catalog, Plugins, Knowledge, OAuth, Updates
 * - Project Harness Secrets & Skills (`/projects/:projectId/harness/resources/secrets|skills`)
 * - Marketplace (`/projects?view=marketplace`)
 * - Usage & Costs (`/projects?view=usage`)
 * - Personal Settings (`/projects?view=settings&section=...`)
 */
export class ConsoleSettingsPage {
  readonly page: Page;
  readonly consoleNav: Locator;
  readonly settingsNav: Locator;

  // Providers
  readonly providerNameInput: Locator;
  readonly providerBaseUrlInput: Locator;
  readonly providerApiKeyInput: Locator;
  readonly addProviderButton: Locator;

  // Models
  readonly modelCategoryTabs: Locator;
  readonly addModelButton: Locator;
  readonly syncModelsButton: Locator;
  readonly modelNameInput: Locator;

  // Secrets (Project Harness)
  readonly secretNameInput: Locator;
  readonly secretValueInput: Locator;
  readonly saveSecretButton: Locator;

  // MCP
  readonly newMcpServerButton: Locator;

  // Skills (Project Harness)
  readonly newSkillButton: Locator;
  readonly skillScopeFilterSelect: Locator;

  // Marketplace
  readonly marketplaceSearchInput: Locator;

  // Usage & Costs
  readonly usageRangeFieldset: Locator;
  readonly usageSummarySection: Locator;

  // Settings
  readonly interfaceLanguageSelect: Locator;
  readonly localUsernameInput: Locator;
  readonly saveUsernameButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.consoleNav = page.getByRole('navigation', { name: /Console categories|Categorias do Console/i });
    this.settingsNav = page.getByRole('navigation', { name: /^(Settings|Configuração|Configurações)$/i });

    // Providers
    this.providerNameInput = page.getByRole('textbox', { name: /Provider name|Nome do provider/i });
    this.providerBaseUrlInput = page.getByRole('textbox', { name: /Provider base URL|URL base do provider/i });
    this.providerApiKeyInput = page.getByLabel(/Default API key|Chave de API padrão/i);
    this.addProviderButton = page.getByRole('button', { name: /Create provider|Criar provider|Add provider|Adicionar provider|New provider|Novo provider/i });

    // Models
    this.modelCategoryTabs = page.getByRole('tablist', { name: /Model categories|Categorias de modelo/i });
    this.addModelButton = page.getByRole('button', { name: /Add model|Adicionar modelo/i });
    this.syncModelsButton = page.getByRole('button', { name: /Sync|Sincronizar/i });
    this.modelNameInput = page.getByRole('textbox', { name: /Model name|Nome do modelo/i });

    // Secrets
    this.secretNameInput = page.getByLabel(/Secret name|Nome do segredo|Variable name/i).first();
    this.secretValueInput = page.getByLabel(/Secret value|Valor do segredo|Value/i).first();
    this.saveSecretButton = page.locator('form button[type="submit"]').first();

    // MCP
    this.newMcpServerButton = page.getByRole('button', { name: /New server|Novo servidor|Add server|Adicionar servidor/i });

    // Skills
    this.newSkillButton = page.getByRole('button', { name: /New skill|Nova skill|Create skill|Criar skill/i });
    this.skillScopeFilterSelect = page.getByLabel(/Scope|Escopo/i).first();

    // Marketplace
    this.marketplaceSearchInput = page.getByPlaceholder(/Search|Buscar/i).first();

    // Usage & Costs
    this.usageRangeFieldset = page.getByRole('group', { name: /Period|Período/i });
    this.usageSummarySection = page.locator('section[aria-label*="usage summary" i], section[aria-label*="resumo de uso" i]');

    // Settings
    this.interfaceLanguageSelect = page.getByLabel(/Interface language|Idioma da interface|Language|Idioma/i);
    this.localUsernameInput = page.getByLabel(/Display name|Username|Nome de exibição|Nome local/i);
    this.saveUsernameButton = page.getByRole('button', { name: /^(Save name|Salvar nome|Save|Salvar)$/i }).first();
  }

  async gotoConsoleSection(section: HubConsoleSection): Promise<void> {
    await this.page.goto(`/projects?view=console&section=${encodeURIComponent(section)}`);
    await expect(this.page).toHaveURL(/[?&]view=console(?:&|$)/);
    await expect(this.consoleNav).toBeVisible();
  }

  async gotoProviders(): Promise<void> {
    await this.gotoConsoleSection('providers');
    await expect(this.page.getByRole('heading', { name: /^Providers$/i }).first()).toBeVisible();
  }

  async gotoModels(): Promise<void> {
    await this.gotoConsoleSection('models');
    await expect(this.page.getByRole('heading', { name: /^Models$/i }).first()).toBeVisible();
  }

  async gotoMcps(): Promise<void> {
    await this.gotoConsoleSection('mcp');
    await expect(this.page.getByRole('heading', { name: /^MCP$/i }).first()).toBeVisible();
  }

  async gotoAcp(): Promise<void> {
    await this.gotoConsoleSection('acp');
  }

  async gotoCatalog(): Promise<void> {
    await this.gotoConsoleSection('catalog');
  }

  async gotoPlugins(): Promise<void> {
    await this.gotoConsoleSection('plugins');
  }

  async gotoKnowledge(): Promise<void> {
    await this.gotoConsoleSection('knowledge');
  }

  async gotoOAuth(): Promise<void> {
    await this.gotoConsoleSection('oauth');
  }

  async gotoUpdates(): Promise<void> {
    await this.gotoConsoleSection('updates');
  }

  async gotoProjectSecrets(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/secrets`);
    await expect(this.page.locator('[data-harness-shell]')).toBeVisible();
  }

  async gotoProjectSkills(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/skills`);
    await expect(this.page.locator('[data-harness-shell]')).toBeVisible();
  }

  async gotoMarketplace(category?: string): Promise<void> {
    const query = category ? `/projects?view=marketplace&category=${encodeURIComponent(category)}` : '/projects?view=marketplace';
    await this.page.goto(query);
    await expect(this.page).toHaveURL(/[?&]view=marketplace/);
  }

  async gotoUsage(projectId?: string): Promise<void> {
    const query = projectId ? `/projects?view=usage&project=${encodeURIComponent(projectId)}` : '/projects?view=usage';
    await this.page.goto(query);
    await expect(this.usageRangeFieldset).toBeVisible();
  }

  async gotoSettings(section: HubSettingsSection = 'account'): Promise<void> {
    await this.page.goto(`/projects?view=settings&section=${encodeURIComponent(section)}`);
    await expect(this.page).toHaveURL(/[?&]view=settings/);
  }

  async selectConsoleNavItem(label: string | RegExp): Promise<void> {
    const item = this.consoleNav.getByRole('button', { name: label }).first();
    await expect(item).toBeVisible();
    await item.click();
  }

  async createCustomProvider(input: CreateProviderFormInput): Promise<void> {
    await expect(this.providerNameInput).toBeVisible();
    await this.providerNameInput.fill(input.name);
    await this.providerBaseUrlInput.fill(input.baseUrl);
    if (input.apiKey !== undefined) {
      await this.providerApiKeyInput.fill(input.apiKey);
    }
    await expect(this.addProviderButton).toBeEnabled();
    await this.addProviderButton.click();
    await expect(this.page.getByText(input.name).first()).toBeVisible();
  }

  async selectModelCategory(label: string | RegExp): Promise<void> {
    const tab = this.modelCategoryTabs.getByRole('tab', { name: label }).first();
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }

  async upsertProjectSecret(name: string, value: string): Promise<void> {
    await expect(this.secretNameInput).toBeVisible();
    await this.secretNameInput.fill(name);
    await this.secretValueInput.fill(value);
    await expect(this.saveSecretButton).toBeEnabled();
    await this.saveSecretButton.click();
    await expect(this.page.getByText(name).first()).toBeVisible();
  }

  async selectUsageRange(label: string | RegExp): Promise<void> {
    const button = this.usageRangeFieldset.getByRole('button', { name: label }).first();
    await expect(button).toBeVisible();
    await button.click();
  }

  async setInterfaceLanguage(language: 'en' | 'pt' | 'es'): Promise<void> {
    await expect(this.interfaceLanguageSelect).toBeVisible();
    await this.interfaceLanguageSelect.selectOption(language);
  }
}
