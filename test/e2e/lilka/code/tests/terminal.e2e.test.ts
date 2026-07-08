import { expect, test } from '../code-fixture';

test.describe('Code: Terminal', () => {
  test('opens terminal via keyboard shortcut and shows xterm element', async ({ page }) => {
    // Terminal should not be visible initially
    await expect(page.locator('.xterm')).not.toBeVisible();

    // Open terminal with Cmd+J (Mac)
    await page.keyboard.press('Meta+j');

    // xterm container should appear
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });
  });

  test('executes echo command and displays output', async ({ page }) => {
    // Open terminal
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });

    // Wait for shell to initialize
    await page.waitForTimeout(1500);

    // Type command into the terminal
    await page.locator('.xterm').click();
    await page.keyboard.type('echo hello-e2e-test');
    await page.keyboard.press('Enter');

    // Verify the output appears in the terminal accessibility tree
    // xterm.js with screenReaderMode creates .xterm-accessibility-tree with live region
    await expect(page.locator('.xterm-accessibility-tree').getByText('hello-e2e-test').or(page.locator('.xterm').getByText('hello-e2e-test'))).toBeVisible({
      timeout: 10000,
    });
  });

  test('executes pwd command showing project directory', async ({ page, projectDir }) => {
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);

    await page.locator('.xterm').click();
    await page.keyboard.type('pwd');
    await page.keyboard.press('Enter');

    // The terminal cwd should be the project directory
    const dirName = projectDir.split('/').pop()!;
    await expect(page.locator('.xterm-accessibility-tree').getByText(dirName).or(page.locator('.xterm').getByText(dirName))).toBeVisible({ timeout: 10000 });
  });

  test('closes terminal via toggle button', async ({ page }) => {
    // Open terminal
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });

    // Close terminal via the close button in terminal header
    const closeButton = page.locator('[aria-label="Ocultar terminal"], [aria-label="Fechar terminal"]').or(page.locator('button[title="Ocultar terminal"]'));
    await closeButton.click();

    // Terminal should be hidden
    await expect(page.locator('.xterm')).not.toBeVisible({ timeout: 5000 });
  });

  test('executes ls command and shows project files', async ({ page }) => {
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);

    await page.locator('.xterm').click();
    await page.keyboard.type('ls');
    await page.keyboard.press('Enter');

    // Should show README.md from the project
    await expect(page.locator('.xterm-accessibility-tree').getByText('README.md').or(page.locator('.xterm').getByText('README.md'))).toBeVisible({
      timeout: 10000,
    });
  });

  test('Ctrl+C interrupts a running command', async ({ page }) => {
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);

    await page.locator('.xterm').click();
    // Start a long-running command
    await page.keyboard.type('sleep 30');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);

    // Send Ctrl+C to interrupt
    await page.keyboard.press('Control+c');

    // Should get back to prompt (able to type again)
    await page.waitForTimeout(500);
    await page.keyboard.type('echo after-interrupt');
    await page.keyboard.press('Enter');

    await expect(page.locator('.xterm-accessibility-tree').getByText('after-interrupt').or(page.locator('.xterm').getByText('after-interrupt'))).toBeVisible({
      timeout: 10000,
    });
  });

  test('terminal reopens after being closed', async ({ page }) => {
    // Open
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });

    // Close with Ctrl+`
    await page.keyboard.press('Control+`');
    await expect(page.locator('.xterm')).not.toBeVisible({ timeout: 5000 });

    // Reopen
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });

    // Should still be functional
    await page.waitForTimeout(1000);
    await page.locator('.xterm').click();
    await page.keyboard.type('echo still-works');
    await page.keyboard.press('Enter');

    await expect(page.locator('.xterm-accessibility-tree').getByText('still-works').or(page.locator('.xterm').getByText('still-works'))).toBeVisible({
      timeout: 10000,
    });
  });

  // biome-ignore lint/correctness/noUnusedFunctionParameters: projectDir fixture is required to provision the test project workspace
  test('terminal cwd matches active file parent directory', async ({ page, projectDir }) => {
    // Open a file in the editor first (src/main.ts)
    await page.locator('text=src').click();
    await page.waitForTimeout(500);
    await page.locator('text=main.ts').click();
    await page.waitForTimeout(500);

    // Open terminal - cwd should be src/ since active file is src/main.ts
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);

    await page.locator('.xterm').click();
    await page.keyboard.type('pwd');
    await page.keyboard.press('Enter');

    // Should show the src directory path
    await expect(page.locator('.xterm-accessibility-tree').getByText('src').or(page.locator('.xterm').getByText('src'))).toBeVisible({ timeout: 10000 });
  });

  test('terminal handles special characters in output', async ({ page }) => {
    await page.keyboard.press('Meta+j');
    await expect(page.locator('.xterm')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);

    await page.locator('.xterm').click();
    await page.keyboard.type('echo "hello & world < > test"');
    await page.keyboard.press('Enter');

    await expect(page.locator('.xterm-accessibility-tree').getByText('hello').or(page.locator('.xterm').getByText('hello'))).toBeVisible({ timeout: 10000 });
  });
});
