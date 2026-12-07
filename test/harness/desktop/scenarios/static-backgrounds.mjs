export function assertBackgroundAbandonUnchanged(before, after) {
  if (!before?.id || after?.id !== before.id) throw Error('BACKGROUND_ABANDON_MUTATED_ACTIVE');
  return true;
}
export async function focusBackgroundApplyWithTab(page, button) {
  for (let attempts = 1; attempts <= 128; attempts++) {
    await page.keyboard.press('Tab');
    if (await button.evaluate((node) => node === document.activeElement)) return { keyboard: 'Tab', attempts };
  }
  throw Error('BACKGROUND_APPLY_NOT_KEYBOARD_REACHABLE');
}
/** Product UI + normal API oracle; no component replacement or synthetic React state. */
export async function verifyStaticBackgrounds({ page, client, signal, mark = () => {} }) {
  const backgrounds = await client.appearanceBackgroundRouter.queryAppearanceBackgrounds.query();
  const legacy = backgrounds.find((row) => row.definition?.renderer === 'react-bits' && row.definition.effect !== 'none');
  if (!legacy) throw new Error('STATIC_BACKGROUND_LEGACY_PRESET_FIXTURE_MISSING');
  await client.appearanceBackgroundRouter.activateAppearanceBackground.mutate({ id: legacy.id });
  await page.reload({ waitUntil: 'domcontentloaded' });
  signal?.throwIfAborted();
  const surface = page.locator(`[data-background-effect="${legacy.definition.effect}"]`).first();
  await surface.waitFor({ state: 'attached', timeout: 15000 });
  const observed = await surface.evaluate((element) => ({
    tag: element.tagName,
    renderer: element.getAttribute('data-background-renderer'),
    canvasChildren: element.querySelectorAll('canvas').length,
    animationName: getComputedStyle(element).animationName,
    animations: element.getAnimations({ subtree: true }).length,
  }));
  if (observed.tag !== 'DIV' || observed.renderer !== 'css-static' || observed.canvasChildren || observed.animations || observed.animationName !== 'none')
    throw new Error(`BACKGROUND_IS_NOT_STATIC:${JSON.stringify(observed)}`);
  await page.evaluate(() => {
    location.hash = '#/projects?view=settings&section=appearance';
  });
  const catalog = page.getByRole('region', { name: /^(Available backgrounds|Fundos disponíveis|Fondos disponibles)$/i });
  await catalog.waitFor({ state: 'visible', timeout: 15000 });
  await catalog.locator('article').first().waitFor({ state: 'visible', timeout: 15000 });
  const previews = await catalog.locator('canvas,[data-background-preview],[data-background-effect]').count();
  if (previews !== 0) throw new Error(`BACKGROUND_CATALOG_PREVIEWS_MOUNTED:${previews}`);
  const selectedBefore = catalog.getByRole('button', { name: /^(Selected|Selecionado|Seleccionado)$/i });
  if ((await selectedBefore.count()) !== 1 || !(await selectedBefore.isDisabled())) throw Error('BACKGROUND_SELECTED_NOT_ACCESSIBLY_DISABLED');
  const firstApply = catalog.getByRole('button', { name: /^(Apply|Aplicar)$/i }).first();
  const abandonFocus = await focusBackgroundApplyWithTab(page, firstApply);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    location.hash = '#/projects';
  });
  assertBackgroundAbandonUnchanged(legacy, await client.appearanceBackgroundRouter.queryActiveAppearanceBackground.query());
  await page.evaluate(() => {
    location.hash = '#/projects?view=settings&section=appearance';
  });
  await catalog.waitFor({ state: 'visible', timeout: 15000 });
  const applyFocus = await focusBackgroundApplyWithTab(page, catalog.getByRole('button', { name: /^(Apply|Aplicar)$/i }).first());
  await page.keyboard.press('Enter');
  let active;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    active = await client.appearanceBackgroundRouter.queryActiveAppearanceBackground.query();
    if (active?.id && active.id !== legacy.id) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!active?.id || active.id === legacy.id || !backgrounds.some((row) => row.id === active.id)) throw new Error('BACKGROUND_UI_APPLY_NOT_DURABLE');
  if (await catalog.locator('canvas,[data-background-preview],[data-background-effect]').count()) throw new Error('BACKGROUND_PREVIEW_APPEARED_AFTER_APPLY');
  const selectedAfter = catalog.getByRole('button', { name: /^(Selected|Selecionado|Seleccionado)$/i });
  await selectedAfter.waitFor({ state: 'visible', timeout: 15000 });
  if ((await selectedAfter.count()) !== 1 || !(await selectedAfter.isDisabled())) throw Error('BACKGROUND_APPLIED_SELECTED_STATE_INVALID');
  mark('static-background-and-no-preview-ui-validated');
  return {
    status: 'passed',
    selectedLegacyId: legacy.id,
    legacyEffect: legacy.definition.effect,
    observed,
    catalogItems: await catalog.locator('article').count(),
    previewCount: 0,
    uiAppliedId: active.id,
    actualGpuConsumptionMeasured: false,
    keyboard: { abandon: abandonFocus, apply: applyFocus, enterApplied: true, selectedDisabled: true },
    cancelScope: 'abandon-before-apply-no-staged-cancel-control',
    abandonPreservedActive: true,
    unrelatedPreviews: 'outside-this-background-only-oracle',
  };
}
