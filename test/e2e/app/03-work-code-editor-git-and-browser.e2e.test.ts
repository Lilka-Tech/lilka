import { writeFileSync } from 'node:fs';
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

const INITIAL_README = '# Work Surface E2E\n\nReal Monaco and Git workspace verification.\n';
const INITIAL_APP_TS = ['export function greetWorkspace(name: string): string {', '  return `Hello, ${name}!`;', '}', ''].join('\n');
const SEARCH_TARGET_TOKEN = 'LILKA_UNIQUE_SEARCH_ANCHOR_9471';
const INITIAL_SEARCH_TARGET_TS = [
  `export const SEARCH_ANCHOR = '${SEARCH_TARGET_TOKEN}';`,
  'export function locateAnchor(): string {',
  '  return SEARCH_ANCHOR;',
  '}',
  '',
].join('\n');

test.describe('Project Work Surface: Explorer, Monaco Editor, Search, Git Diff & Browser @smoke', () => {
  let control: E2EControlClient;
  let pageErrors: Error[];
  let projectId: string;
  let projectRoot: string;

  test.beforeEach(async ({ page, request, baseURL }) => {
    pageErrors = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error);
    });

    control = new E2EControlClient({ baseUrl: baseURL, request });
    const resetResult = await control.reset({
      seed: {
        ...BASE_SEED,
        project: {
          name: 'Work Surface Project',
          description: 'Real workspace files and git repository',
          files: {
            '.gitignore': '.agents/\n',
            'README.md': INITIAL_README,
            'src/app.ts': INITIAL_APP_TS,
            'src/search-target.ts': INITIAL_SEARCH_TARGET_TS,
          },
          gitInit: true,
          initialCommitMessage: 'Initial workspace commit',
        },
      },
    });

    projectId = resetResult.seeded!.project!.id;
    projectRoot = resetResult.seeded!.project!.localFolderPath!;
  });

  test.afterEach(() => {
    expect(pageErrors, `Unexpected uncaught page errors: ${pageErrors.map((err) => err.message).join('; ')}`).toEqual([]);
  });

  test('lists real workspace files in Explorer and opens TypeScript file in Monaco editor @smoke', async ({ page }) => {
    const { work } = createPageObjects(page);

    await work.goto(projectId);
    await work.openFilesExplorer();

    // Top-level real files and directories appear in the explorer tree.
    await expect(work.explorerEntry(/README\.md/i)).toBeVisible();
    const srcFolder = work.explorerEntry(/^Expand folder src$|src/i);
    await expect(srcFolder).toBeVisible();

    // Expand `src` directory and click `app.ts` to open it in Monaco editor.
    await srcFolder.click();
    const appFile = work.explorerEntry(/app\.ts/i);
    await expect(appFile).toBeVisible();
    await appFile.click();

    await work.expectEditorTabVisible('app.ts');
    await work.expectMonacoContent('greetWorkspace');
  });

  test('searches text across workspace files and navigates to the matching file in Monaco @smoke', async ({ page }) => {
    const { work } = createPageObjects(page);

    await work.goto(projectId);
    await work.quickOpenFile(SEARCH_TARGET_TOKEN, 'search-target.ts');

    await work.expectEditorTabVisible('search-target.ts');
    await work.expectMonacoContent(SEARCH_TARGET_TOKEN);
  });

  test('reflects real disk edits in live Git Changes diff panel and file explorer without polling sleeps @smoke', async ({ page }) => {
    const { work } = createPageObjects(page);

    await work.goto(projectId);
    await work.openChanges();
    await expect(work.changesCleanStatus).toContainText(/Clean worktree|Árvore de trabalho limpa/i);

    // Modify a tracked file and add a new untracked file directly on disk inside the seeded temp repo.
    const updatedLine = '  return `Updated live diff for ${name}!`;';
    writeFileSync(path.join(projectRoot, 'src/app.ts'), ['export function greetWorkspace(name: string): string {', updatedLine, '}', ''].join('\n'), 'utf8');
    writeFileSync(path.join(projectRoot, 'src/live-added.ts'), 'export const LIVE_ADDED = true;\n', 'utf8');

    // Changes panel refreshes automatically via the real filesystem watcher subscription.
    await work.expectChangedFile(/app\.ts/i);
    await work.expectChangedFile(/live-added\.ts/i);

    // Real git diff hunks render inside the Changes panel.
    await expect(work.changesList).toContainText('Updated live diff for');

    // Switch back to Files explorer and confirm the new file on disk is reflected live.
    await work.openFilesExplorer();
    const srcFolder = work.explorerEntry(/^(Expand|Collapse) folder src$|^src$/i);
    await expect(srcFolder).toBeVisible();
    if ((await srcFolder.getAttribute('aria-expanded')) === 'false') {
      await srcFolder.click();
    }
    await expect(work.explorerEntry(/live-added\.ts/i)).toBeVisible();
  });

  test('opens Work Browser panel cleanly with navigation toolbar controls @smoke', async ({ page }) => {
    const { work } = createPageObjects(page);

    await work.goto(projectId);
    await work.openBrowser();

    await expect(work.browserUrlInput).toBeVisible();
    await expect(work.browserBackButton).toBeVisible();
    await expect(work.browserForwardButton).toBeVisible();
    await expect(work.browserReloadButton).toBeVisible();
    await expect(work.browserToolbar).toBeVisible();
  });
});
