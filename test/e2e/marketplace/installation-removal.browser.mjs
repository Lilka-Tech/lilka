import assert from 'node:assert/strict';

/** Run against an installed, selected inert fixture on the real Marketplace page. */
export async function assertMarketplaceRemovalRefresh(page, { title, verifyRemoved, verifyRetained }) {
  if (verifyRetained) {
    await page.getByRole('button', { name: 'Remover', exact: true }).last().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await verifyRetained();
    const pattern = '**/trpc/pluginRouter.removePlugin*';
    await page.route(pattern, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'QA removal unavailable', code: -32603, data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 503 } } }),
      }),
    );
    try {
      await page.getByRole('button', { name: 'Remover', exact: true }).last().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click();
      await page.getByText('QA removal unavailable', { exact: true }).first().waitFor();
      await verifyRetained();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    } finally {
      await page.unroute(pattern);
    }
  }
  await page.getByRole('button', { name: 'Remover', exact: true }).last().click();
  const confirmation = page.getByRole('dialog');
  await confirmation.getByRole('button', { name: 'Remover', exact: true }).click();
  await confirmation.waitFor({ state: 'hidden' });
  await verifyRemoved();
  const entry = page.getByRole('option').filter({ has: page.getByText(title, { exact: true }) });
  assert.equal(await entry.count(), 1, 'The catalog fixture remains available after uninstall');
  await entry.locator('[title="Instalado"]').waitFor({ state: 'hidden', timeout: 10000 });
  await entry.click();
  await page.getByRole('button', { name: 'Instalar', exact: true }).last().waitFor();
  assert.equal(await page.getByRole('button', { name: 'Remover', exact: true }).count(), 0);
  await page.reload();
  await page.getByText(title, { exact: true }).first().click();
  await page.getByRole('button', { name: 'Instalar', exact: true }).last().waitFor();
}
