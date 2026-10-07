/** Replay with Playwright CLI run-code against start-memory-learning-ui-fixture.ts only. */
module.exports = async function validateMemoryUi(page) {
  const origin = new URL(page.url()).origin;
  if (!/^http:\/\/(localhost|127\.0\.0\.1):5144$/.test(origin)) throw new Error('Expected the owned memory UI fixture on port 5144');
  const fixture = await page.evaluate(() => fetch('/__memory-ui-fixture').then((response) => response.json()));
  if (fixture.fixture !== 'memory-learning-ui' || fixture.isolated !== true) throw new Error('Memory UI fixture marker missing; no writes allowed');
  const checks = [];
  page.setDefaultTimeout(15000);
  const errors = [];
  const onError = (error) => errors.push(error.message);
  page.on('pageerror', onError);
  const verify = (condition, label) => {
    if (!condition) throw new Error(label);
    checks.push(label);
  };
  const body = page.getByRole('textbox', { name: 'Markdown memory content', exact: true });
  const save = page.getByRole('button', { name: 'Save memory', exact: true });
  async function ready() {
    await body.waitFor({ timeout: 30000 });
  }
  async function saved(value, secondaryTitle) {
    await body.fill(value + '\n');
    await body.fill(value);
    let release;
    let started;
    let continued;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    const requestStarted = new Promise((resolve) => {
      started = resolve;
    });
    const resumed = new Promise((resolve) => {
      continued = resolve;
    });
    const pattern = '**/*memoryRouter.writeMemory*';
    const holdWrite = async (route) => {
      started();
      await held;
      await route.continue();
      continued();
    };
    await page.route(pattern, holdWrite);
    const writeResponse = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes('memoryRouter.writeMemory'));
    try {
      await save.click();
      await requestStarted;
      verify(!(await body.isEditable()), 'in-flight write protects editor: ' + value.split('\n')[0]);
      verify(
        await page.getByRole('button', { name: 'Principal memory', exact: true }).isDisabled(),
        'in-flight write protects navigation: ' + value.split('\n')[0],
      );
      verify(await page.getByRole('button', { name: 'New memory', exact: true }).isDisabled(), 'in-flight write protects new path: ' + value.split('\n')[0]);
    } finally {
      release();
      await resumed;
      await page.unroute(pattern, holdWrite);
    }
    const response = await writeResponse;
    if (!response.ok()) throw new Error('Memory write HTTP failure');
    const payload = await response.json();
    if ((Array.isArray(payload) ? payload : [payload]).some((item) => item.error)) throw new Error('Memory write RPC failure');
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Save memory' && b.disabled) &&
        !document.querySelector('textarea[aria-label="Markdown memory content"]')?.readOnly,
    );
    await page.reload();
    await ready();
    if (secondaryTitle) {
      await page.getByRole('button', { name: secondaryTitle, exact: true }).click();
      await page.waitForFunction((value) => document.querySelector('textarea[aria-label="Markdown memory content"]')?.value === value, value);
    }
    verify((await body.inputValue()) === value, 'write survives reload: ' + value.split('\n')[0]);
  }
  async function fit(label) {
    const result = await page.locator('.memory-editor-layout').evaluate((el) => ({
      width: innerWidth,
      right: el.getBoundingClientRect().right,
      columns: getComputedStyle(el).gridTemplateColumns,
      scroll: document.documentElement.scrollWidth,
    }));
    verify(result.right <= result.width + 1 && result.scroll <= result.width + 1, label + ': editor within viewport');
  }
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin + '/projects');
    await page.getByRole('button', { name: 'Harness — manage resources and configure the project', exact: true }).first().click();
    const projectId = new URL(page.url()).pathname.split('/')[2];
    if (!projectId || projectId !== fixture.projectId) throw new Error('Fixture project mismatch');
    const projectUrl = origin + '/projects/' + projectId + '/harness/resources/memories';
    await page.goto(projectUrl);
    await ready();
    verify(await page.getByRole('button', { name: 'Expand section Memory engine', exact: true }).isVisible(), 'engine starts collapsed');
    verify(
      (await page.getByRole('button', { name: 'Collapse section Learning and feedback', exact: true }).count()) === 1,
      'learning remains independent of collapsed engine',
    );
    await saved('# Project UI regression\nShared memory persisted from Firefox.');
    await page.getByRole('button', { name: 'Show preview', exact: true }).click();
    await page.getByText('Shared memory persisted from Firefox.', { exact: false }).last().waitFor();
    checks.push('principal preview reads persisted project memory');
    const inject = page.getByRole('checkbox', { name: 'Inject principal memory', exact: true });
    if (await inject.isChecked()) await inject.click();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll('input[type="checkbox"]')).find((el) => el.parentElement?.textContent?.includes('Inject principal memory'))
          ?.checked,
    );
    await page.reload();
    await ready();
    verify(!(await inject.isChecked()), 'principal injection toggle persists off');
    if (!(await inject.isChecked())) await inject.click();
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll('input[type="checkbox"]')).find((el) => el.parentElement?.textContent?.includes('Inject principal memory'))
          ?.checked,
    );
    await page.reload();
    await ready();
    verify(await inject.isChecked(), 'principal injection toggle persists on');
    const name = page.getByRole('textbox', { name: 'New memory', exact: true });
    await name.fill('ui-regression/nested.md');
    await page.getByRole('button', { name: 'New memory', exact: true }).click();
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Secondary UI regression');
    await saved('# Secondary UI regression\nNested project memory.', 'Secondary UI regression');
    // Reload deliberately selects the principal again; select the persisted secondary in the tree.
    await page.getByRole('button', { name: 'Secondary UI regression', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="Markdown memory content"]')?.value.includes('Nested project memory.'));
    checks.push('nested memory tree navigation and persistence');
    await page.getByRole('searchbox', { name: 'Search memories', exact: true }).fill('Secondary UI regression');
    await page.getByRole('button', { name: 'Secondary UI regression', exact: true }).waitFor();
    verify(await page.getByRole('button', { name: 'Secondary UI regression', exact: true }).isVisible(), 'search keeps matching memory navigable');
    await page.getByRole('searchbox', { name: 'Search memories', exact: true }).fill('');
    await page.getByRole('button', { name: 'Expand section Memory engine', exact: true }).click();
    await page.getByRole('region', { name: 'Draft', exact: true }).getByRole('button', { name: 'Create draft', exact: true }).click();
    const draft = page.locator('#memory-engine-draft-editor');
    await draft.waitFor();
    const original = await draft.inputValue();
    await draft.fill(original + ' ');
    await page.getByRole('button', { name: 'Collapse section Memory engine', exact: true }).click();
    await page.getByRole('button', { name: 'Expand section Memory engine', exact: true }).click();
    verify((await draft.inputValue()) === original + ' ', 'collapse preserves unsaved draft');
    verify(await page.getByRole('button', { name: 'Propose activation', exact: true }).isDisabled(), 'dirty unevaluated draft cannot activate');
    await page.setViewportSize({ width: 760, height: 900 });
    await fit('project narrow');
    await page.goto(origin + '/projects?view=settings&section=memory');
    await ready();
    verify((await body.inputValue()) !== '# Project UI regression\nShared memory persisted from Firefox.', 'user editor does not expose project memory');
    await saved('# User UI regression\nPrivate profile memory from Firefox.');
    await page.setViewportSize({ width: 480, height: 900 });
    await fit('user 480px');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Expand section Memory engine', exact: true }).click();
    verify(
      (await page
        .locator('.lk-spotlight-card')
        .first()
        .evaluate((el) => getComputedStyle(el, '::before').display)) === 'none',
      'reduced motion disables spotlight',
    );
    await fit('user reduced motion');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: 'Collapse section Learning and feedback', exact: true }).scrollIntoViewIfNeeded();
    verify(await page.getByText('Synthetic feedback: publication was not checked.', { exact: true }).isVisible(), 'seeded feedback visible independently');
    await page.screenshot({ path: '/tmp/lilka-memory-ui-feedback-final.png' });
    await page.goto(origin + '/projects/' + projectId + '/harness/resources/improvements');
    await page.getByRole('button', { name: /Synthetic skill package/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    verify(await dialog.getByText('SKILL.md', { exact: true }).isVisible(), 'review exposes skill package files');
    await dialog.getByRole('button', { name: 'Validate skill package', exact: true }).click();
    await dialog.getByRole('status').filter({ hasText: 'Validation passed' }).waitFor({ timeout: 30000 });
    checks.push('isolated skill package validation succeeds in UI');
    await page.screenshot({ path: '/tmp/lilka-memory-ui-review-final.png' });
    await page.setViewportSize({ width: 480, height: 900 });
    const bounds = await dialog.boundingBox();
    verify(bounds.x >= 0 && bounds.x + bounds.width <= 481, 'review dialog fits 480px');
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await page.goto(projectUrl);
    await ready();
    verify((await body.inputValue()) === '# Project UI regression\nShared memory persisted from Firefox.', 'user write leaves project principal unchanged');
    verify(errors.length === 0, 'no browser page errors');
    return { browser: page.context().browser().browserType().name(), checks, pageErrors: errors };
  } finally {
    page.off('pageerror', onError);
  }
};
