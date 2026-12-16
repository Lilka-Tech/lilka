import { expect, type Locator, type Page } from '@playwright/test';

export type WorkSidePanelView = 'conversations' | 'tasks' | 'files' | 'changes' | 'terminal' | 'browser';

/**
 * Page Object for the Project Work surface (`/projects/:projectId/work`):
 * - Side panel view switcher (Threads, Line tasks, Files, Changes, Terminal, Browser)
 * - Project file explorer & quick file search
 * - Monaco editor tabs & content assertions
 * - Project text search panel
 * - Git changes/diff list
 * - Integrated Work Browser panel
 */
export class WorkPage {
  readonly page: Page;
  readonly workLayout: Locator;
  readonly sidePanel: Locator;
  readonly sidePanelToolbar: Locator;
  readonly fileExplorer: Locator;
  readonly fileTree: Locator;
  readonly fileSearchInput: Locator;
  readonly fileSearchListbox: Locator;
  readonly openEditorTabs: Locator;
  readonly monacoEditor: Locator;
  readonly codeSearchPanel: Locator;
  readonly codeSearchInput: Locator;
  readonly changesList: Locator;
  readonly changesCleanStatus: Locator;
  readonly browserToolbar: Locator;
  readonly browserUrlInput: Locator;
  readonly browserBackButton: Locator;
  readonly browserForwardButton: Locator;
  readonly browserReloadButton: Locator;
  readonly browserNewTabButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.workLayout = page.locator('.lk-work-layout');
    this.sidePanel = page.locator('aside.lk-work-side-panel-surface');
    this.sidePanelToolbar = page.getByRole('toolbar', { name: /Side panel view|Visão do painel lateral/i });
    this.fileExplorer = page.locator('aside[aria-label="Project explorer"], aside[aria-label="Explorador do projeto"]');
    this.fileTree = page.getByRole('group', { name: /File tree|Árvore de arquivos/i });
    this.fileSearchInput = page.getByRole('textbox', { name: /Search project files|Buscar arquivos do projeto/i });
    this.fileSearchListbox = page.getByRole('listbox', { name: /Files found|Arquivos encontrados/i });
    this.openEditorTabs = page.getByRole('tablist', { name: /Open files|Arquivos abertos/i });
    this.monacoEditor = page.locator('.monaco-editor');
    this.codeSearchPanel = page.locator('aside[aria-label="Search project"], aside[aria-label="Buscar no projeto"]');
    this.codeSearchInput = page.getByRole('textbox', { name: /Search project|Buscar no projeto/i });
    this.changesList = page.locator('section[aria-label="Changes list"], section[aria-label="Lista de alterações"]');
    this.changesCleanStatus = this.sidePanel.getByRole('status');
    this.browserToolbar = page.getByRole('toolbar', { name: /Browser tools|Browser toolbar|Ferramentas do navegador|Barra do navegador|Work browser/i });
    this.browserUrlInput = this.sidePanel.locator('input[aria-label*="URL" i], input[placeholder*="URL" i], input[placeholder*="https://" i]').first();
    this.browserBackButton = this.sidePanel.getByRole('button', { name: /^(Back|Voltar)$/i });
    this.browserForwardButton = this.sidePanel.getByRole('button', { name: /^(Forward|Avançar)$/i });
    this.browserReloadButton = this.sidePanel.getByRole('button', { name: /^(Reload|Recarregar)$/i });
    this.browserNewTabButton = this.sidePanel.getByRole('button', { name: /New tab|Nova aba/i });
  }

  async goto(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/work`);
    await expect(this.workLayout).toBeVisible();
    await expect(this.sidePanel).toBeVisible();
  }

  sidePanelViewButton(view: WorkSidePanelView): Locator {
    return this.sidePanelToolbar.locator(`[data-view="${view}"] button`);
  }

  async openSidePanelView(view: WorkSidePanelView): Promise<void> {
    await expect(this.sidePanelToolbar).toBeVisible();
    const button = this.sidePanelViewButton(view);
    if ((await button.count()) > 0 && (await button.isVisible())) {
      await button.click();
    }
  }

  async openFilesExplorer(): Promise<void> {
    await expect(this.sidePanelToolbar).toBeVisible();
    const filesButton = this.sidePanelViewButton('files');
    await expect(this.fileExplorer.or(filesButton).first()).toBeVisible();
    if (!(await this.fileExplorer.isVisible())) {
      await filesButton.click();
    }
    await expect(this.fileExplorer).toBeVisible();
  }

  explorerEntry(name: string | RegExp): Locator {
    return this.fileExplorer.getByRole('button', { name }).or(this.fileExplorer.getByRole('gridcell', { name })).first();
  }

  async openFileFromExplorer(fileName: string): Promise<void> {
    await this.openFilesExplorer();
    const entry = this.explorerEntry(new RegExp(escapeRegExp(fileName), 'i'));
    await expect(entry).toBeVisible();
    await entry.click();
    await this.expectEditorTabVisible(fileName);
  }

  async quickOpenFile(query: string, matchName?: string): Promise<void> {
    await this.openFilesExplorer();
    await expect(this.fileSearchInput).toBeVisible();
    await this.fileSearchInput.fill(query);
    await expect(this.fileSearchListbox).toBeVisible();
    const option = this.fileSearchListbox.getByRole('option', { name: new RegExp(escapeRegExp(matchName ?? query), 'i') }).first();
    await expect(option).toBeVisible();
    await option.click();
  }

  editorTab(fileName: string | RegExp): Locator {
    return this.openEditorTabs.getByRole('tab', { name: typeof fileName === 'string' ? new RegExp(escapeRegExp(fileName), 'i') : fileName }).first();
  }

  async expectEditorTabVisible(fileName: string | RegExp): Promise<void> {
    await expect(this.editorTab(fileName)).toBeVisible();
  }

  async expectMonacoContent(expectedText: string | RegExp, timeout = 15_000): Promise<void> {
    await expect(this.monacoEditor.first()).toBeVisible({ timeout });
    await expect(this.monacoEditor.first()).toContainText(expectedText, { timeout });
  }

  async searchProjectText(query: string): Promise<void> {
    await expect(this.codeSearchInput).toBeVisible();
    await this.codeSearchInput.fill(query);
    await this.codeSearchInput.press('Enter');
  }

  async openChanges(): Promise<void> {
    await expect(this.sidePanelToolbar).toBeVisible();
    const changesTab = this.sidePanelToolbar.getByRole('tab', { name: /^(Changes|Alterações|Cambios)$/i });
    const changesButton = this.sidePanelViewButton('changes');
    await expect(changesTab.or(changesButton).first()).toBeVisible();
    if (!(await changesTab.isVisible())) {
      await changesButton.click();
    }
    await expect(changesTab).toBeVisible();
    await expect(this.changesList.or(this.changesCleanStatus).first()).toBeVisible();
  }

  async expectChangedFile(filePath: string | RegExp): Promise<void> {
    await expect(this.changesList).toBeVisible();
    await expect(this.changesList).toContainText(filePath);
  }

  async openBrowser(): Promise<void> {
    await expect(this.sidePanelToolbar).toBeVisible();
    const browserTab = this.sidePanelToolbar.getByRole('tab', { name: /^(Browser|Navegador)$/i });
    const browserButton = this.sidePanelViewButton('browser');
    await expect(browserTab.or(browserButton).first()).toBeVisible();
    if (!(await browserTab.isVisible())) {
      await browserButton.click();
    }
    await expect(this.browserToolbar.or(this.browserUrlInput).first()).toBeVisible();
  }

  async navigateWorkBrowser(url: string): Promise<void> {
    await this.openBrowser();
    await expect(this.browserUrlInput).toBeVisible();
    await this.browserUrlInput.fill(url);
    await this.browserUrlInput.press('Enter');
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
