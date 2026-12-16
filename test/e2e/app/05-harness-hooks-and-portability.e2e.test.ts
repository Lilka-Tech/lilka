import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createPageObjects, E2EControlClient } from './pages';

const BASE_USER_SETTINGS = {
  onboardingCompleted: true,
  interfaceLanguage: 'en' as const,
  chatTitleEnabled: false,
  taskTitleEnabled: false,
};

function collectFilesRecursively(rootDir: string): string[] {
  if (!existsSync(rootDir)) return [];
  const entries = readdirSync(rootDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursively(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

test.describe('Project Harness navigation, scoped Hooks, .agents/ portability sync, and legacy redirects', () => {
  let control: E2EControlClient;

  test.beforeEach(async ({ request }) => {
    control = new E2EControlClient({ request });
    await control.reset();
  });

  test('@full navigates across all key Project Harness sections cleanly', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-fixture',
        models: [{ name: 'e2e-model', supportsTools: true, supportsStreaming: true }],
      },
      project: {
        name: 'Harness Navigation Project',
        description: 'Project for verifying all Harness resource sections',
        gitInit: true,
      },
      agent: {
        name: 'Release Engineer',
        description: 'Audits releases and runs verification',
        systemPrompt: 'You verify releases carefully.',
      },
      line: {
        name: 'Deploy Pipeline',
        description: 'Automated deployment line',
        steps: [
          {
            name: 'Validate',
            agentName: 'Release Engineer',
            allowedNextStepNames: ['Finalizado'],
          },
        ],
      },
    });

    const projectId = seeded.project!.id;
    const { harness } = createPageObjects(page);

    await harness.goto(projectId, 'general');
    await expect(harness.projectNameInput).toHaveValue('Harness Navigation Project');
    await expect(harness.dotAgentsPathText.first()).toBeVisible({ timeout: 15_000 });

    await harness.openAgents();
    await expect(harness.shell).toContainText('Release Engineer');

    await harness.openLines();
    await expect(harness.shell).toContainText('Deploy Pipeline');

    await harness.openSkills();
    await expect(harness.shell).toContainText(/\.agents\/skills|Skills/i);

    await harness.openHooks();
    await expect(harness.shell).toContainText(/Hook Packs|Pacotes de hooks|\.agents\/hooks/i);

    await harness.openTriggers();
    await expect(harness.shell).toContainText(/Triggers|\.agents\/triggers/i);

    await harness.openTools();
    await expect(harness.shell).toContainText(/Tools|\.agents\/tools/i);

    await harness.openMemories();
    await expect(page.locator('[data-memory-workspace="project"]')).toBeVisible();
    await expect(harness.shell).toContainText(/\.agents\/memories/i);

    expect(pageErrors).toEqual([]);
  });

  test('@full creates and saves a project-scoped Hook pack via UI, persists across reload, and syncs .agents/ portable files on disk', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-fixture',
        models: [{ name: 'e2e-model', supportsTools: true, supportsStreaming: true }],
      },
      project: {
        name: 'Portable Hooks Project',
        description: 'Verifies .agents/ hooks and agent portability sync',
        gitInit: true,
      },
      agent: {
        name: 'Policy Guardian',
        description: 'Enforces workspace guardrails',
        systemPrompt: 'Guard every file modification with policy checks.',
      },
    });

    const projectId = seeded.project!.id;
    const workspaceDir = seeded.project!.localFolderPath!;
    const { harness } = createPageObjects(page);

    // Ensure .agents/ sharing/adoption completes from General settings
    await harness.ensureDotAgentsSynced(projectId);

    // Open Hooks section and create a new project-scoped Hook Pack
    await harness.openHooks();
    const newPackButton = page.getByRole('button', { name: /^(New|Novo|Novo pacote de hooks)$/i }).first();
    await expect(newPackButton).toBeVisible();
    await newPackButton.click();

    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toBeVisible();

    const nameInput = createDialog
      .getByPlaceholder(/Project Guardrails|Guardrails/i)
      .or(createDialog.getByLabel(/^(Name|Nome)$/i))
      .first();
    await expect(nameInput).toBeVisible();
    await nameInput.fill('E2E Guardrails');

    const slugInput = createDialog
      .getByPlaceholder(/project-guardrails/i)
      .or(createDialog.getByLabel(/Folder slug|Slug/i))
      .first();
    await expect(slugInput).toBeVisible();
    await slugInput.fill('e2e-guardrails');

    const descInput = createDialog
      .getByPlaceholder(/Describe the purpose|Descreva/i)
      .or(createDialog.getByLabel(/Description|Descrição/i))
      .first();
    if (await descInput.isVisible()) {
      await descInput.fill('Automated E2E hook pack persisted to .agents/hooks/');
    }

    const confirmCreateBtn = createDialog.getByRole('button', { name: /Criar pacote|Create pack/i });
    await expect(confirmCreateBtn).toBeEnabled();
    await confirmCreateBtn.click();
    await expect(createDialog).toBeHidden({ timeout: 15_000 });

    // Confirm pack editor opens for project:e2e-guardrails
    await expect(page).toHaveURL(/\/harness\/resources\/hooks\/project%3Ae2e-guardrails\/hooks/);
    await expect(harness.shell).toContainText('E2E Guardrails');

    // Expand the first hook event (or pre_tool_use) and activate + save the hook
    const configureEventButton = harness.shell.getByRole('button', { name: /^(Configurar|Configure)$/i }).first();
    await expect(configureEventButton).toBeVisible();
    await configureEventButton.click();

    const activateAndSaveButton = harness.shell.getByRole('button', { name: /Ativar e salvar hook|Activate and save/i });
    await expect(activateAndSaveButton).toBeVisible();
    await activateAndSaveButton.click();

    // Wait for the hook to report active status (1/N active)
    await expect(harness.shell.getByText(/^1\/\d+\s+active$/i).first()).toBeVisible({ timeout: 15_000 });

    // Reload page and confirm hook pack + active hook persisted
    await page.reload();
    await expect(harness.shell).toBeVisible();
    await expect(harness.shell).toContainText('E2E Guardrails');
    await expect(harness.shell.getByText(/^1\/\d+\s+active$/i).first()).toBeVisible({ timeout: 15_000 });

    // Verify .agents/ portability files exist on disk inside the seeded workspace
    const dotAgentsDir = path.join(workspaceDir, '.agents');
    expect(existsSync(dotAgentsDir)).toBe(true);

    const hookPackDir = path.join(dotAgentsDir, 'hooks', 'e2e-guardrails');
    const hookManifestPath = path.join(hookPackDir, 'index.ts');
    await expect.poll(() => existsSync(hookManifestPath), { timeout: 10_000 }).toBe(true);
    expect(readFileSync(hookManifestPath, 'utf8')).toContain('E2E Guardrails');

    const hookPackFiles = collectFilesRecursively(hookPackDir);
    const savedEventHookFiles = hookPackFiles.filter((filePath) => filePath.endsWith('.ts') && path.basename(filePath) !== 'index.ts');
    expect(savedEventHookFiles.length).toBeGreaterThanOrEqual(1);
    expect(readFileSync(savedEventHookFiles[0]!, 'utf8')).toContain('defineHook');

    // Verify portable agent projection also synced to .agents/
    const allDotAgentsFiles = collectFilesRecursively(dotAgentsDir);
    const agentMarkdownFiles = allDotAgentsFiles.filter((filePath) => filePath.endsWith('agent.md'));
    expect(agentMarkdownFiles.length).toBeGreaterThanOrEqual(1);
    const agentContents = agentMarkdownFiles.map((filePath) => readFileSync(filePath, 'utf8'));
    expect(agentContents.some((content) => content.includes('Policy Guardian'))).toBe(true);

    expect(pageErrors).toEqual([]);
  });

  test('@full redirects legacy harness routes cleanly without errors', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      project: {
        name: 'Legacy Redirect Project',
        gitInit: true,
      },
      line: {
        name: 'Redirected Line',
        steps: [{ name: 'StepOne', allowedNextStepNames: ['Finalizado'] }],
      },
    });

    const projectId = seeded.project!.id;
    const lineId = seeded.line!.id;
    const { harness } = createPageObjects(page);

    // 1. Legacy `/harness/settings/system-one` -> `/harness/resources/general`
    await page.goto(`/projects/${encodeURIComponent(projectId)}/harness/settings/system-one`);
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/harness/resources/general$`));
    await expect(harness.shell).toBeVisible();
    await expect(harness.projectNameInput).toHaveValue('Legacy Redirect Project');

    // 2. Legacy `/harness/resources/sharing` -> `/harness/resources/general`
    await page.goto(`/projects/${encodeURIComponent(projectId)}/harness/resources/sharing`);
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/harness/resources/general$`));
    await expect(harness.projectNameInput).toBeVisible();

    // 3. Legacy `/harness/overview` -> `/harness/resources/agents`
    await page.goto(`/projects/${encodeURIComponent(projectId)}/harness/overview`);
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/harness/resources/agents$`));
    await expect(harness.shell).toBeVisible();

    // 4. Legacy `/harness/workshop/lines/:lineId/flow` -> `/harness/resources/lines/:lineId/flow`
    await page.goto(`/projects/${encodeURIComponent(projectId)}/harness/workshop/lines/${encodeURIComponent(lineId)}/flow`);
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/harness/resources/lines/${lineId}/flow$`));
    await expect(harness.shell).toContainText('Redirected Line');

    expect(pageErrors).toEqual([]);
  });
});
