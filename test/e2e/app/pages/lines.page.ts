import { expect, type Locator, type Page } from '@playwright/test';

export type LineEditorSection = 'overview' | 'details' | 'flow' | 'participants' | 'variables' | 'rules' | 'executions' | 'versions';

/**
 * Page Object for Lines & Stations (formerly Agencies):
 * - Harness Lines list & Flow/Stations editor (`/projects/:projectId/harness/resources/lines/...`)
 * - Work Line Monitor & Station Track (`/projects/:projectId/work?view=agencies&agency=:lineId`)
 * - Task creation, execution view, and DSH Inspector (`Inspect` tab / timeline / node tabs)
 */
export class LinesPage {
  readonly page: Page;
  readonly monitorSection: Locator;
  readonly executionSection: Locator;
  readonly stationCards: Locator;
  readonly newLineButton: Locator;
  readonly lineSearchInput: Locator;
  readonly openExecutionButton: Locator;
  readonly stationsTab: Locator;
  readonly runsTab: Locator;
  readonly sidebarCreateTaskButton: Locator;
  readonly taskInputTextarea: Locator;
  readonly runTaskButton: Locator;
  readonly viewLineButton: Locator;
  readonly cancelTaskButton: Locator;
  readonly retryTaskButton: Locator;
  readonly executionTab: Locator;
  readonly inspectTab: Locator;
  readonly dshTimeline: Locator;
  readonly dshFilterInput: Locator;
  readonly dshNodeTabs: Locator;
  readonly errorAlerts: Locator;

  constructor(page: Page) {
    this.page = page;
    this.monitorSection = page.locator('[data-line-monitor="true"]');
    this.executionSection = page
      .locator(
        'section[data-work-main="true"], section[aria-label="Line task execution"], section[aria-label="Execução de tarefa da Line"], section[aria-label="Ejecución de tarea de Line"]',
      )
      .first();
    this.stationCards = page.locator('[data-station-id]');
    this.newLineButton = page.getByRole('button', { name: /^(New|Novo|Nova)$/i });
    this.lineSearchInput = page.getByRole('textbox', { name: /Search lines|Buscar lines/i });
    this.openExecutionButton = page.getByRole('button', { name: /Open execution|Abrir execução/i });
    this.stationsTab = this.monitorSection.getByRole('tab', { name: /^Stations$/i });
    this.runsTab = this.monitorSection.getByRole('tab', { name: /^(Tasks|Tarefas|Tareas|Runs|Execuções|Ejecuciones)$/i });
    this.sidebarCreateTaskButton = this.monitorSection.getByRole('button', {
      name: /^(New task|Nova tarefa|Nueva tarea|New task for|Nova task para|Nueva tarea para)/i,
    });
    this.taskInputTextarea = page.getByPlaceholder(/Describe the task|Descreva a tarefa|Context, command/i);
    this.runTaskButton = page.getByRole('button', { name: /^(Run task|Run|Executar tarefa|Executar)$/i });
    this.viewLineButton = page.getByRole('button', { name: /View Line|Ver Line/i });
    this.cancelTaskButton = page.getByRole('button', { name: /^(Cancel|Cancelar)$/i });
    this.retryTaskButton = page.getByRole('button', { name: /Run again|Executar novamente/i });
    this.executionTab = page.getByRole('tab', { name: /^(Execution|Execução)$/i });
    this.inspectTab = page.getByRole('tab', { name: /^Inspect$/i });
    this.dshTimeline = page.getByRole('tree', { name: /DSH execution timeline|Timeline de execução DSH/i });
    this.dshFilterInput = page.getByRole('textbox', { name: /Filter timeline events|Filtrar eventos da timeline/i });
    this.dshNodeTabs = page.getByRole('tablist', { name: /Node inspection tabs|Abas de inspeção do nó/i });
    this.errorAlerts = page.getByRole('alert');
  }

  async gotoHarnessLines(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/lines`);
    await expect(this.page.locator('[data-harness-shell]')).toBeVisible();
  }

  async gotoLineEditor(projectId: string, lineId: string, section: LineEditorSection = 'flow'): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/lines/${encodeURIComponent(lineId)}/${encodeURIComponent(section)}`);
    await expect(this.page.locator('[data-harness-shell]')).toBeVisible();
  }

  async gotoLineMonitor(projectId: string, lineId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/work?view=agencies&agency=${encodeURIComponent(lineId)}`);
    await expect(this.monitorSection).toBeVisible();
  }

  async gotoLineTask(projectId: string, lineId: string, taskId: string): Promise<void> {
    await this.page.goto(
      `/projects/${encodeURIComponent(projectId)}/work?view=agencies&agency=${encodeURIComponent(lineId)}&task=${encodeURIComponent(taskId)}`,
    );
    await expect(this.executionSection).toBeVisible();
  }

  async createNewLineInHarness(): Promise<void> {
    await expect(this.newLineButton).toBeVisible();
    await this.newLineButton.click();
    await expect(this.page).toHaveURL(/\/harness\/resources\/lines\/[^/]+\//);
  }

  lineItemInHarness(name: string | RegExp): Locator {
    return this.page.getByRole('button', { name }).first();
  }

  async selectLineInHarness(name: string): Promise<void> {
    const item = this.lineItemInHarness(new RegExp(escapeRegExp(name), 'i'));
    await expect(item).toBeVisible();
    await item.click();
    await expect(this.page).toHaveURL(/\/harness\/resources\/lines\/[^/]+\//);
  }

  stationCard(stationName: string | RegExp): Locator {
    return this.stationCards.filter({ hasText: stationName }).first();
  }

  async openStationsTab(): Promise<void> {
    await expect(this.stationsTab).toBeVisible();
    await this.stationsTab.click();
    await expect(this.stationsTab).toHaveAttribute('aria-selected', 'true');
  }

  async openRunsTab(): Promise<void> {
    await expect(this.runsTab).toBeVisible();
    await this.runsTab.click();
    await expect(this.runsTab).toHaveAttribute('aria-selected', 'true');
  }

  async startTaskFromMonitor(prompt: string): Promise<void> {
    await expect(this.sidebarCreateTaskButton.first()).toBeVisible();
    await this.sidebarCreateTaskButton.first().click();
    await expect(this.taskInputTextarea).toBeVisible();
    await this.taskInputTextarea.fill(prompt);
    await expect(this.runTaskButton).toBeEnabled();
    await this.runTaskButton.click();
    await expect(this.taskInputTextarea).toBeHidden({ timeout: 15_000 });
  }

  taskRowInMonitor(promptOrLabel: string | RegExp): Locator {
    return this.monitorSection.getByRole('button', { name: promptOrLabel }).first();
  }

  async openTaskFromMonitor(promptOrLabel: string | RegExp): Promise<void> {
    await expect.poll(async () => (await this.executionSection.isVisible()) || (await this.monitorSection.isVisible()), { timeout: 15_000 }).toBe(true);
    if (await this.executionSection.isVisible()) {
      return;
    }
    if (await this.runsTab.isVisible()) {
      await this.openRunsTab();
    }
    const row = this.taskRowInMonitor(promptOrLabel);
    await expect(row).toBeVisible();
    await row.click();
    await expect(this.executionSection).toBeVisible();
  }

  async waitForTaskStatus(statusText: string | RegExp, timeout = 30_000): Promise<void> {
    const pattern = typeof statusText === 'string' ? new RegExp(escapeRegExp(statusText)) : statusText;
    await expect
      .poll(
        async () => {
          const target = (await this.executionSection.isVisible()) ? this.executionSection : this.monitorSection;
          return target.innerText().catch(() => '');
        },
        { timeout },
      )
      .toMatch(pattern);
  }

  async openInspectTab(): Promise<void> {
    await expect(this.inspectTab).toBeVisible();
    await this.inspectTab.click();
    await expect(this.inspectTab).toHaveAttribute('aria-selected', 'true');
  }

  async openExecutionTab(): Promise<void> {
    await expect(this.executionTab).toBeVisible();
    await this.executionTab.click();
    await expect(this.executionTab).toHaveAttribute('aria-selected', 'true');
  }

  async openDshInspector(): Promise<void> {
    if (await this.inspectTab.isVisible()) {
      await this.openInspectTab();
    }
    await expect(this.dshTimeline).toBeVisible({ timeout: 15_000 });
  }

  async filterDshTimeline(query: string): Promise<void> {
    await expect(this.dshFilterInput).toBeVisible();
    await this.dshFilterInput.fill(query);
  }

  async selectDshNode(label: string | RegExp): Promise<void> {
    await expect(this.dshTimeline).toBeVisible();
    const item = this.dshTimeline.getByRole('treeitem', { name: label }).first();
    await expect(item).toBeVisible();
    await item.click();
  }

  async selectDshDetailTab(tabName: string | RegExp): Promise<void> {
    await expect(this.dshNodeTabs).toBeVisible();
    const tab = this.dshNodeTabs.getByRole('tab', { name: tabName }).first();
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
