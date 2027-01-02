import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createPageObjects, E2EControlClient } from './pages';

const BASE_SEED = {
  userSettings: {
    interfaceLanguage: 'en' as const,
    onboardingCompleted: true,
    chatTitleEnabled: false,
  },
  provider: {
    name: 'e2e-fixture',
    modelName: 'e2e-model',
  },
};

test.describe('Onboarding, Hub Navigation, Projects & Global Chrome @smoke', () => {
  let control: E2EControlClient;
  let pageErrors: Error[];

  test.beforeEach(async ({ page, request, baseURL }) => {
    pageErrors = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error);
    });

    control = new E2EControlClient({ baseUrl: baseURL, request });
    await control.reset({ seed: BASE_SEED });
  });

  test.afterEach(() => {
    expect(pageErrors, `Unexpected uncaught page errors: ${pageErrors.map((err) => err.message).join('; ')}`).toEqual([]);
  });

  test('loads Home cleanly and navigates across all primary Hub routes @smoke', async ({ page }) => {
    const { appShell, chat } = createPageObjects(page);

    await appShell.gotoHome();
    await chat.waitForReady();
    await expect(page).toHaveURL(/\/projects\?view=home/);

    await appShell.navigateHubViaSidebar('projects');
    await expect(appShell.projectSearchInput).toBeVisible();
    await expect(appShell.newProjectButton).toBeVisible();

    await appShell.navigateHubViaSidebar('console');
    await expect(page).toHaveURL(/\/projects\?view=console/);
    await expect(page.getByRole('navigation', { name: /Console categories|Categorias do Console/i })).toBeVisible();

    await appShell.navigateHubViaSidebar('usage');
    await expect(page).toHaveURL(/\/projects\?view=usage/);
    await expect(appShell.usageNavButton).toHaveAttribute('aria-current', 'page');

    await appShell.navigateHubViaSidebar('settings');
    await expect(page).toHaveURL(/\/projects\?view=settings/);
    await expect(appShell.settingsNavButton).toHaveAttribute('aria-current', 'page');

    await appShell.navigateHubViaSidebar('home');
    await expect(page).toHaveURL(/\/projects\?view=home/);
    await chat.waitForReady();
  });

  test('creates a project via UI, switches between seeded projects, and enforces project-scoped boundaries @smoke', async ({ page }) => {
    const alphaSeed = await control.seed({
      provider: BASE_SEED.provider,
      project: {
        name: 'Alpha Boundary Project',
        description: 'Workspace Alpha',
        files: {
          'alpha-only.txt': 'ALPHA_WORKSPACE_BOUNDARY_TOKEN\n',
        },
        gitInit: true,
      },
      agent: {
        name: 'Alpha Specialist',
        projectId: 'seeded',
      },
    });
    const betaSeed = await control.seed({
      provider: BASE_SEED.provider,
      project: {
        name: 'Beta Boundary Project',
        description: 'Workspace Beta',
        files: {
          'beta-only.txt': 'BETA_WORKSPACE_BOUNDARY_TOKEN\n',
        },
        gitInit: true,
      },
      agent: {
        name: 'Beta Specialist',
        projectId: 'seeded',
      },
    });

    const alphaProject = alphaSeed.project!;
    const betaProject = betaSeed.project!;
    const { appShell, chat, work } = createPageObjects(page);

    // Create a fresh project through the Hub UI dialog and confirm it opens its Work surface.
    const uiProjectDir = mkdtempSync(path.join(tmpdir(), 'lilka-e2e-ui-project-'));
    try {
      await appShell.gotoProjects();
      await expect(appShell.projectCard('Alpha Boundary Project')).toBeVisible();
      await expect(appShell.projectCard('Beta Boundary Project')).toBeVisible();

      await appShell.newProjectButton.click();
      const createDialog = page.getByRole('dialog', { name: /New project|Novo projeto/i });
      await expect(createDialog).toBeVisible();
      await createDialog.getByLabel(/Project name|Nome do projeto/i).fill('Gamma UI Project');
      await createDialog.getByRole('textbox', { name: /Local folder|Pasta local/i }).fill(uiProjectDir);
      await createDialog.getByLabel(/Description|Descrição/i).fill('Created via Playwright E2E dialog');
      await createDialog.getByRole('button', { name: /Save project|Salvar projeto/i }).click();
      await expect(createDialog).toBeHidden();
      await expect(page).toHaveURL(/\/projects\/[^/]+\/work/);
      await expect(appShell.surfaceSwitchButton).toBeVisible();

      // Return to Projects hub, verify all 3 projects appear, and open Project Alpha.
      await appShell.gotoProjects();
      await expect(appShell.projectCard('Gamma UI Project')).toBeVisible();
      await appShell.openProjectByName('Alpha Boundary Project');
      await expect(page).toHaveURL(new RegExp(`/projects/${alphaProject.id}/work`));
      await chat.waitForReady();

      // Verify Alpha's workspace files and project-scoped agent are visible without Beta leakage.
      await work.openFilesExplorer();
      await expect(work.explorerEntry(/alpha-only\.txt/i)).toBeVisible();
      await expect(work.explorerEntry(/beta-only\.txt/i)).toHaveCount(0);

      await chat.selectAgent('Alpha Specialist');
      const alphaOptions = await chat.agentPickerButton.locator('option').allTextContents();
      expect(alphaOptions.some((label) => label.includes('Alpha Specialist'))).toBe(true);
      expect(alphaOptions.some((label) => label.includes('Beta Specialist'))).toBe(false);

      // Switch directly to Project Beta through the titlebar Project Switcher dropdown.
      const projectSwitcherTrigger = appShell.titlebar.getByRole('button', { name: /Alpha Boundary Project/i });
      await expect(projectSwitcherTrigger).toBeVisible();
      await projectSwitcherTrigger.click();

      const switcherMenu = page.getByRole('menu', { name: /Select project|Selecionar projeto/i });
      await expect(switcherMenu).toBeVisible();
      await switcherMenu.getByRole('menuitemradio', { name: 'Beta Boundary Project' }).click();
      await expect(page).toHaveURL(new RegExp(`/projects/${betaProject.id}/work`));
      await expect(appShell.titlebar.getByRole('button', { name: /Beta Boundary Project/i })).toBeVisible();

      // Verify Beta's workspace files and project-scoped agent are isolated from Alpha.
      await work.openFilesExplorer();
      await expect(work.explorerEntry(/beta-only\.txt/i)).toBeVisible();
      await expect(work.explorerEntry(/alpha-only\.txt/i)).toHaveCount(0);

      await chat.selectAgent('Beta Specialist');
      const betaOptions = await chat.agentPickerButton.locator('option').allTextContents();
      expect(betaOptions.some((label) => label.includes('Beta Specialist'))).toBe(true);
      expect(betaOptions.some((label) => label.includes('Alpha Specialist'))).toBe(false);
    } finally {
      rmSync(uiProjectDir, { recursive: true, force: true });
    }
  });

  test('opens, closes, executes actions in Command Palette, and toggles active theme @smoke', async ({ page }) => {
    const { appShell } = createPageObjects(page);

    await appShell.gotoHome();

    // Open and close Command Palette with Escape.
    await appShell.openCommandPalette();
    await expect(appShell.commandPaletteOptions.first()).toBeVisible();
    await appShell.closeCommandPalette();

    // Toggle theme via Command Palette and verify active theme flips and persists across reload.
    const initialTheme = await appShell.getActiveTheme();
    expect(['light', 'dark']).toContain(initialTheme);

    const toggledTheme = await appShell.toggleThemeViaCommandPalette();
    expect(toggledTheme).not.toBe(initialTheme);
    expect(['light', 'dark']).toContain(toggledTheme);

    await page.reload();
    await expect(appShell.hubSidebar).toBeVisible();
    await expect.poll(() => appShell.getActiveTheme()).toBe(toggledTheme);

    // Execute a navigation command via Command Palette.
    await appShell.runCommandPaletteAction('Console');
    await expect(page).toHaveURL(/\/projects\?view=console/);
    await expect(appShell.consoleNavButton).toHaveAttribute('aria-current', 'page');
  });
});
