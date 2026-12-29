import { expect, type Locator, type Page } from '@playwright/test';

export type HubConsoleSection =
  | 'overview'
  | 'catalog'
  | 'agents'
  | 'lines'
  | 'commands'
  | 'skills'
  | 'tools'
  | 'hooks'
  | 'mcp'
  | 'plugins'
  | 'knowledge'
  | 'providers'
  | 'models'
  | 'acp'
  | 'oauth';
export type HubSettingsSection = 'account' | 'handoff' | 'execution';

/**
 * Page Object for the top-level Lilka AppShell chrome:
 * - Projects hub sidebar (Home / Projects / Notifications / Marketplace / Usage / Console / Settings)
 * - Unified Electron-style titlebar (project switcher, surface switch, right-panel dock toggle)
 * - Global Command Palette (`Meta+K` / `Ctrl+K`) and theme switching
 */
export class AppShellPage {
  readonly page: Page;
  readonly hubSidebar: Locator;
  readonly titlebar: Locator;
  readonly homeNavButton: Locator;
  readonly projectsNavButton: Locator;
  readonly notificationsTriggerButton: Locator;
  readonly marketplaceNavButton: Locator;
  readonly usageNavButton: Locator;
  readonly consoleNavButton: Locator;
  readonly settingsNavButton: Locator;
  readonly surfaceSwitchButton: Locator;
  readonly titlebarHomeLink: Locator;
  readonly rightSidebarToggleButton: Locator;
  readonly projectSearchInput: Locator;
  readonly newProjectButton: Locator;
  readonly projectList: Locator;
  readonly commandPaletteDialog: Locator;
  readonly commandPaletteInput: Locator;
  readonly commandPaletteList: Locator;
  readonly commandPaletteOptions: Locator;

  constructor(page: Page) {
    this.page = page;
    this.hubSidebar = page.locator('aside.lk-projects-sidebar');
    this.titlebar = page.locator('.lk-electron-titlebar');
    this.homeNavButton = this.hubSidebar.getByRole('button', { name: /^(Lil K-agent|Home)$/i });
    this.projectsNavButton = this.hubSidebar.getByRole('button', { name: /^(Projects|Projetos)$/i });
    this.notificationsTriggerButton = page.getByTestId('titlebar-notifications-trigger');
    this.marketplaceNavButton = this.hubSidebar.getByRole('button', { name: /^Marketplace$/i });
    this.usageNavButton = this.hubSidebar.getByRole('button', { name: /^(Usage and costs|Utilização e custos|Usage|Uso)$/i });
    this.consoleNavButton = this.hubSidebar.getByRole('button', { name: /^Console$/i });
    this.settingsNavButton = this.hubSidebar.getByRole('button', { name: /^(Settings|Configuração|Configurações)$/i });
    this.surfaceSwitchButton = page.getByTestId('titlebar-surface-switch');
    this.titlebarHomeLink = this.titlebar.getByRole('link', { name: /^(Projects|Projetos)$/i });
    this.rightSidebarToggleButton = this.titlebar.locator('button.lk-titlebar-dock-toggle--right');
    this.projectSearchInput = page.getByPlaceholder(/Search projects|Buscar projetos/i);
    this.newProjectButton = page
      .getByTestId('projects-add-button')
      .or(page.getByRole('button', { name: /New project|Novo projeto|\+ Folder/i }))
      .first();
    this.projectList = page.getByRole('list', { name: /Project list|Lista de projetos/i });
    this.commandPaletteDialog = page.getByRole('dialog', { name: /Command palette|Paleta de comandos/i });
    this.commandPaletteInput = page.getByRole('combobox', { name: /Search commands|Buscar comandos/i });
    this.commandPaletteList = page.getByRole('listbox', { name: /Commands|Comandos/i });
    this.commandPaletteOptions = this.commandPaletteDialog.getByRole('option');
  }

  async gotoHome(): Promise<void> {
    await this.page.goto('/projects?view=home');
    await expect(this.hubSidebar).toBeVisible();
    await expect(this.homeNavButton).toHaveAttribute('aria-current', 'page');
  }

  async gotoProjects(): Promise<void> {
    await this.page.goto('/projects');
    await expect(this.hubSidebar).toBeVisible();
    await expect(this.projectSearchInput).toBeVisible();
  }

  async gotoConsole(section?: HubConsoleSection): Promise<void> {
    const query = section ? `/projects?view=console&section=${encodeURIComponent(section)}` : '/projects?view=console';
    await this.page.goto(query);
    await expect(this.hubSidebar).toBeVisible();
    await expect(this.consoleNavButton).toHaveAttribute('aria-current', 'page');
  }

  async gotoUsage(projectId?: string): Promise<void> {
    const query = projectId ? `/projects?view=usage&project=${encodeURIComponent(projectId)}` : '/projects?view=usage';
    await this.page.goto(query);
    await expect(this.hubSidebar).toBeVisible();
    await expect(this.usageNavButton).toHaveAttribute('aria-current', 'page');
  }

  async gotoSettings(section: HubSettingsSection = 'account'): Promise<void> {
    await this.page.goto(`/projects?view=settings&section=${encodeURIComponent(section)}`);
    await expect(this.hubSidebar).toBeVisible();
    await expect(this.settingsNavButton).toHaveAttribute('aria-current', 'page');
  }

  async gotoMarketplace(category?: string): Promise<void> {
    const query = category ? `/projects?view=marketplace&category=${encodeURIComponent(category)}` : '/projects?view=marketplace';
    await this.page.goto(query);
    await expect(this.hubSidebar).toBeVisible();
    await expect(this.marketplaceNavButton).toHaveAttribute('aria-current', 'page');
  }

  async gotoProjectWork(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/work`);
    await expect(this.surfaceSwitchButton).toBeVisible();
  }

  async gotoProjectHarness(projectId: string, section = 'agents'): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/${encodeURIComponent(section)}`);
    await expect(this.page.locator('[data-harness-shell]')).toBeVisible();
  }

  async navigateHubViaSidebar(view: 'home' | 'projects' | 'marketplace' | 'usage' | 'console' | 'settings'): Promise<void> {
    const buttonByView: Record<typeof view, Locator> = {
      home: this.homeNavButton,
      projects: this.projectsNavButton,
      marketplace: this.marketplaceNavButton,
      usage: this.usageNavButton,
      console: this.consoleNavButton,
      settings: this.settingsNavButton,
    };
    const button = buttonByView[view];
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute('aria-current', 'page');
  }

  projectCard(name: string | RegExp): Locator {
    return this.projectList.locator('[data-testid^="project-card-"]', { hasText: name }).first();
  }

  async openProjectByName(name: string): Promise<void> {
    const card = this.projectCard(name);
    await expect(card).toBeVisible();
    await card.locator('[data-testid^="project-action-open-"]').or(card).first().click();
    await expect(this.page).toHaveURL(/\/projects\/[^/]+\/work/);
    await expect(this.surfaceSwitchButton).toBeVisible();
  }

  async switchProjectSurface(): Promise<void> {
    await expect(this.surfaceSwitchButton).toBeVisible();
    await this.surfaceSwitchButton.click();
  }

  async toggleWorkRightSidebar(): Promise<void> {
    await expect(this.rightSidebarToggleButton).toBeVisible();
    await this.rightSidebarToggleButton.click();
  }

  async openCommandPalette(): Promise<void> {
    // Shift+Meta+P / Shift+Control+P opens the palette even when an input is focused.
    const shortcut = process.platform === 'darwin' ? 'Meta+Shift+P' : 'Control+Shift+P';
    await this.page.keyboard.press(shortcut);
    await expect(this.commandPaletteDialog).toBeVisible();
    await expect(this.commandPaletteInput).toBeVisible();
  }

  async closeCommandPalette(): Promise<void> {
    if (await this.commandPaletteDialog.isVisible()) {
      await this.page.keyboard.press('Escape');
      await expect(this.commandPaletteDialog).toBeHidden();
    }
  }

  async runCommandPaletteAction(query: string): Promise<void> {
    if (!(await this.commandPaletteDialog.isVisible())) {
      await this.openCommandPalette();
    }
    await this.commandPaletteInput.fill(query);
    await expect(this.commandPaletteOptions.first()).toBeVisible();
    await this.commandPaletteInput.press('Enter');
    await expect(this.commandPaletteDialog).toBeHidden();
  }

  async getActiveTheme(): Promise<string> {
    return this.page.evaluate(() => {
      const root = document.documentElement;
      if (root.classList.contains('dark')) return 'dark';
      if (root.style.colorScheme === 'dark' || root.style.colorScheme === 'light') return root.style.colorScheme;
      return root.dataset.theme || root.getAttribute('data-theme') || 'light';
    });
  }

  async toggleThemeViaCommandPalette(): Promise<string> {
    const before = await this.getActiveTheme();
    await this.openCommandPalette();
    await this.commandPaletteInput.fill(before === 'dark' ? 'light' : 'dark');
    const option = this.commandPaletteDialog.getByRole('option', { name: /light|dark|claro|escuro/i }).first();
    await expect(option).toBeVisible();
    await option.click();
    await expect(this.commandPaletteDialog).toBeHidden();
    await expect.poll(() => this.getActiveTheme()).not.toBe(before);
    return this.getActiveTheme();
  }
}
