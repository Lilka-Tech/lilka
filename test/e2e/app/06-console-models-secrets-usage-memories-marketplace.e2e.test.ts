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

test.describe('Console Providers & Models, Project Secrets, Usage & Costs, Memories, Settings, and Marketplace', () => {
  let control: E2EControlClient;

  test.beforeEach(async ({ request }) => {
    control = new E2EControlClient({ request });
    await control.reset();
  });

  test('@smoke creates a custom provider in Console and switches across all 4 model categories', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-catalog-provider',
        models: [
          { name: 'e2e-gen-model', interactionKind: 'generative', supportsTools: true, supportsStreaming: true },
          { name: 'e2e-choice-model', interactionKind: 'choice', supportsTools: false, supportsStreaming: false },
          { name: 'e2e-embed-model', interactionKind: 'embedding', supportsTools: false, supportsStreaming: false },
          { name: 'e2e-whisper-model', interactionKind: 'transcription', supportsTools: false, supportsStreaming: false },
        ],
      },
    });

    const { consoleSettings } = createPageObjects(page);

    // 1. Navigate to Console -> Providers, create a custom provider, and confirm reload persistence
    await consoleSettings.gotoProviders();
    await expect(page.getByText(/e2e-catalog-provider/i).first()).toBeVisible();

    await consoleSettings.createCustomProvider({
      name: 'e2e-custom-gateway',
      baseUrl: 'http://127.0.0.1:49999/v1',
      apiKey: 'custom-gateway-e2e-key',
    });

    await page.reload();
    await expect(consoleSettings.consoleNav).toBeVisible();
    await expect(page.getByText(/e2e-custom-gateway/i).first()).toBeVisible({ timeout: 15_000 });

    // 2. Navigate to Console -> Models and switch across all 4 model categories
    await consoleSettings.gotoModels();
    await expect(consoleSettings.modelCategoryTabs).toBeVisible();

    // Category 1: Generation
    await consoleSettings.selectModelCategory(/Geração|Generation/i);
    await expect(page.getByText('e2e-gen-model').first()).toBeVisible();

    // Category 2: Decisions
    await consoleSettings.selectModelCategory(/Decisions/i);
    await expect(page.getByText('e2e-choice-model').first()).toBeVisible();
    await expect(page.getByText('e2e-gen-model')).toHaveCount(0);

    // Category 3: Embeddings
    await consoleSettings.selectModelCategory(/Embeddings/i);
    await expect(page.getByText('e2e-embed-model').first()).toBeVisible();
    await expect(page.getByText('e2e-choice-model')).toHaveCount(0);

    // Category 4: Transcription
    await consoleSettings.selectModelCategory(/Transcrição|Transcription/i);
    await expect(page.getByText('e2e-whisper-model').first()).toBeVisible();
    await expect(page.getByText('e2e-embed-model')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('@smoke creates a project secret, verifies UI masking and zero leakage to portable .agents/ files, and revokes it cleanly', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      project: {
        name: 'Secret Isolation Project',
        description: 'Ensures secrets remain masked and never leak to portable .agents/ files',
        gitInit: true,
      },
      agent: {
        name: 'Vault Auditor',
        systemPrompt: 'Audit secrets strictly without exposing values.',
      },
    });

    const projectId = seeded.project!.id;
    const workspaceDir = seeded.project!.localFolderPath!;
    const secretName = 'E2E_VAULT_TOKEN';
    const secretPlaintext = 'sk_live_E2E_SECRET_NEVER_LEAK_998877';

    const { harness, consoleSettings } = createPageObjects(page);

    // Sync .agents/ first so portable files exist on disk alongside .env projection
    await harness.ensureDotAgentsSynced(projectId);

    // Create secret via Project Harness -> Secrets UI
    await consoleSettings.gotoProjectSecrets(projectId);
    await consoleSettings.upsertProjectSecret(secretName, secretPlaintext);

    // Verify secret row shows masked value and NEVER plaintext in default UI view
    const activeSecretsList = page.getByTestId('active-project-secrets-panel').locator('li').filter({ hasText: secretName });
    const secretRow = activeSecretsList.first();
    await expect(secretRow).toBeVisible();
    await expect(secretRow).toContainText('••••••••');
    await expect(secretRow).not.toContainText(secretPlaintext);

    // Verify Reveal -> Hide toggles plaintext cleanly
    const revealButton = secretRow.getByRole('button', { name: /^(Reveal|Revelar)$/i });
    await revealButton.click();
    await expect(secretRow).toContainText(secretPlaintext);
    const hideButton = secretRow.getByRole('button', { name: /^(Hide|Ocultar)$/i });
    await hideButton.click();
    await expect(secretRow).not.toContainText(secretPlaintext);

    // Verify disk isolation inside .agents/:
    // - Portable files (JSON, YAML, MD, TS, .env.example, etc. — everything except .agents/.env) NEVER contain plaintext
    const dotAgentsDir = path.join(workspaceDir, '.agents');
    const envFilePath = path.join(dotAgentsDir, '.env');
    await expect.poll(() => existsSync(envFilePath), { timeout: 10_000 }).toBe(true);

    const allDotAgentsFiles = collectFilesRecursively(dotAgentsDir);
    const portableFiles = allDotAgentsFiles.filter((filePath) => filePath !== envFilePath);
    expect(portableFiles.length).toBeGreaterThan(0);

    for (const filePath of portableFiles) {
      const content = readFileSync(filePath, 'utf8');
      expect(content, `Secret plaintext leaked into portable file ${filePath}`).not.toContain(secretPlaintext);
    }

    const envExamplePath = path.join(dotAgentsDir, '.env.example');
    if (existsSync(envExamplePath)) {
      const envExampleContent = readFileSync(envExamplePath, 'utf8');
      expect(envExampleContent).toContain(`${secretName}=`);
      expect(envExampleContent).not.toContain(secretPlaintext);
    }

    // Revoke/delete the secret cleanly from UI and verify removal persists across reload
    const revokeButton = secretRow.getByRole('button', { name: /^(Revoke|Revogar|Delete|Excluir)$/i });
    await expect(revokeButton).toBeVisible();
    await revokeButton.click();
    await expect(activeSecretsList).toHaveCount(0, { timeout: 15_000 });

    await page.reload();
    await expect(harness.shell).toBeVisible();
    await expect(activeSecretsList).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('@smoke records real model-http token usage and displays non-zero Usage & Costs metrics with date-range switching', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-usage-provider',
        models: [{ name: 'e2e-usage-model', supportsTools: true, supportsStreaming: true }],
      },
      project: {
        name: 'Usage Telemetry Project',
        description: 'Project for verifying Usage & Costs persistence',
        gitInit: true,
      },
      agent: {
        name: 'Usage Telemetry Runner',
        projectId: 'seeded',
      },
    });

    const projectId = seeded.project!.id;
    const { appShell, chat, consoleSettings } = createPageObjects(page);

    // Execute a real model-http chat turn with explicit non-zero token usage
    await control.enqueueModel({
      id: 'usage-turn-1',
      model: 'e2e-usage-model',
      text: 'Usage telemetry recorded cleanly for this project.',
      usage: { prompt_tokens: 420, completion_tokens: 180, total_tokens: 600 },
    });

    await appShell.gotoProjectWork(projectId);
    await chat.waitForReady();
    await chat.sendMessage('Generate usage telemetry');
    await chat.waitForAssistantReply('Usage telemetry recorded cleanly for this project.');

    // Navigate to Usage view and verify non-zero recorded usage appears
    await consoleSettings.gotoUsage();
    await expect(consoleSettings.usageSummarySection).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('e2e-usage-provider').first()).toBeVisible({ timeout: 15_000 });
    await expect(consoleSettings.usageSummarySection).toContainText('600');

    // Switch across compact date ranges and confirm clean re-rendering with recorded usage preserved
    await consoleSettings.selectUsageRange(/^(7d|7 dias|7 days)$/i);
    await expect(consoleSettings.usageSummarySection).toContainText('600');

    await consoleSettings.selectUsageRange(/^(90d|90 dias|90 days)$/i);
    await expect(consoleSettings.usageSummarySection).toContainText('600');

    await consoleSettings.selectUsageRange(/^(All|Tudo|Todo|Todo o período|All time)$/i);
    await expect(consoleSettings.usageSummarySection).toContainText('600');
    await expect(page.getByText('e2e-usage-provider').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('@full manages Memories explorer, persists Settings preference across reload, and browses Marketplace preview panel', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      project: {
        name: 'Memories & Settings Project',
        gitInit: true,
      },
    });

    const projectId = seeded.project!.id;
    const workspaceDir = seeded.project!.localFolderPath!;
    const { harness, consoleSettings } = createPageObjects(page);

    // 1. Memories Explorer: open project memories, create & save a memory file, verify reload + disk persistence
    await harness.goto(projectId, 'memories');
    const memoryWorkspace = page.locator('[data-memory-workspace="project"]');
    await expect(memoryWorkspace).toBeVisible();

    const newFileInput = memoryWorkspace
      .getByRole('textbox', { name: /New file|Novo arquivo/i })
      .or(memoryWorkspace.locator('input[placeholder*=".md"]'))
      .first();
    await expect(newFileInput).toBeVisible();
    await newFileInput.fill('e2e-notes.md');
    await newFileInput.press('Enter');

    const memoryBody = memoryWorkspace.locator('textarea').first();
    await expect(memoryBody).toBeVisible();
    await memoryBody.fill('# E2E Memory Note\nAlways validate release checklists.');

    const saveMemoryButton = memoryWorkspace.getByRole('button', { name: /Save memory|Salvar memória|^Save$|^Salvar$/i }).first();
    await expect(saveMemoryButton).toBeEnabled();
    await saveMemoryButton.click();

    const persistedMemoryPath = path.join(workspaceDir, '.agents', 'memories', 'e2e-notes.md');
    await expect.poll(() => existsSync(persistedMemoryPath), { timeout: 15_000 }).toBe(true);
    expect(readFileSync(persistedMemoryPath, 'utf8')).toContain('Always validate release checklists.');

    await page.reload();
    await expect(memoryWorkspace).toBeVisible();
    const memoryFileButton = memoryWorkspace.getByRole('button', { name: /e2e-notes\.md/i }).first();
    await expect(memoryFileButton).toBeVisible({ timeout: 15_000 });
    await memoryFileButton.click();
    await expect(memoryWorkspace.locator('textarea').first()).toHaveValue(/Always validate release checklists\./);

    // 2. Settings: update local display name preference and verify persistence across reload
    await consoleSettings.gotoSettings('account');
    await expect(consoleSettings.localUsernameInput).toBeVisible({ timeout: 15_000 });
    await consoleSettings.localUsernameInput.fill('E2E Verification Lead');
    await expect(consoleSettings.saveUsernameButton).toBeEnabled();
    await consoleSettings.saveUsernameButton.click();
    await expect(page.getByText(/Display name saved|Nome de exibição salvo/i)).toBeVisible({ timeout: 15_000 });

    await page.reload();
    await expect(consoleSettings.localUsernameInput).toHaveValue('E2E Verification Lead', { timeout: 15_000 });

    // 3. Marketplace: browse catalog items, open detail & preview dialog without errors
    await consoleSettings.gotoMarketplace();
    await expect(consoleSettings.marketplaceSearchInput).toBeVisible({ timeout: 15_000 });

    // Official bundled hook packs populate the local catalog even offline; select the first item
    const catalogExplorer = page.locator('[data-resource-explorer]');
    await expect(catalogExplorer).toBeVisible();

    // Switch to Hooks category if Discover is still loading or has bundled official hook packs
    const hooksCategoryBtn = page
      .getByRole('navigation', { name: /Marketplace categories|Categorias do Marketplace/i })
      .getByRole('button', { name: /Hooks/i })
      .first();
    if (await hooksCategoryBtn.isVisible()) {
      await hooksCategoryBtn.click();
    }

    const firstCatalogItem = catalogExplorer
      .locator('button')
      .filter({ hasText: /inst\.|Official|Oficial|Hook/i })
      .first();
    await expect(firstCatalogItem).toBeVisible({ timeout: 15_000 });
    await firstCatalogItem.click();

    const previewButton = page.getByRole('button', { name: /^Preview$/i });
    await expect(previewButton).toBeVisible({ timeout: 10_000 });
    await previewButton.click();

    const previewDialog = page.getByRole('dialog');
    await expect(previewDialog).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(previewDialog).toBeHidden({ timeout: 10_000 });

    expect(pageErrors).toEqual([]);
  });
});
