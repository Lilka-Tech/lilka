import { expect, test } from '@playwright/test';

// Foundation guard for the UI: every rendered control must have an accessible
// name and every modal must be announced as one. Runs against the mock-auth
// E2E server, so it needs no real account or API key.

const SURFACES = ['/projects', '/projects?view=console', '/projects?view=settings&section=account', '/marketplace'];

for (const surface of SURFACES) {
  test(`accessible controls on ${surface}`, async ({ page }) => {
    await page.goto(surface);
    await page.waitForTimeout(2500);
    const result = await page.evaluate(() => {
      const accessibleName = (element: Element) =>
        (element.getAttribute('aria-label') || element.getAttribute('aria-labelledby') || element.getAttribute('title') || element.textContent || '').trim();
      const describe = (element: Element) => element.outerHTML.slice(0, 160);
      const unlabeledButtons = [...document.querySelectorAll('button')].filter((button) => !accessibleName(button)).map(describe);
      const unlabeledControls = [...document.querySelectorAll('input, select, textarea')]
        .filter((control) => {
          const element = control as HTMLInputElement;
          if (element.type === 'hidden') return false;
          if (element.getAttribute('aria-label') || element.getAttribute('aria-labelledby') || element.getAttribute('title')) return false;
          if (element.id && document.querySelector(`label[for="${element.id}"]`)) return false;
          return !element.closest('label');
        })
        .map(describe);
      const mislabelledDialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog')]
        .filter((dialog) => {
          const name = dialog.getAttribute('aria-label') || dialog.getAttribute('aria-labelledby');
          return !name;
        })
        .map(describe);
      return { unlabeledButtons, unlabeledControls, mislabelledDialogs };
    });
    expect(result.unlabeledButtons).toEqual([]);
    expect(result.unlabeledControls).toEqual([]);
    expect(result.mislabelledDialogs).toEqual([]);
    // Visual regression of the same surface: chrome, spacing and type scale.
    const name = surface.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'projects';
    await expect(page).toHaveScreenshot(`surface-${name}.png`, { animations: 'disabled', threshold: 0.02, maxDiffPixelRatio: 0.02 });
    // Theme matrix: the same surface must stay readable in dark mode.
    await page.evaluate(() => localStorage.setItem('lilka:theme', 'dark'));
    await page.reload();
    await page.waitForTimeout(2000);
    await expect(page).toHaveScreenshot(`surface-${name}-dark.png`, { animations: 'disabled', threshold: 0.02, maxDiffPixelRatio: 0.02 });
  });
}
